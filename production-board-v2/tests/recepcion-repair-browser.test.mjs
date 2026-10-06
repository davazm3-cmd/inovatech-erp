import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startStack} from './surtido-browser-stack.mjs';
import {shot,region,openReception,reviewReception,recDb} from './recepcion-browser-helpers.mjs';

// Fase 3.3 · reparación H1–H4 en NAVEGADOR REAL (Chromium) contra backend y PostgreSQL reales.
// Opt-in: INNOVATECH_RECEPCION_BROWSER=1 con APP_MODE=local-synthetic APP_PROFILE=h021
// APP_H021_DATABASE=regression y Node 22. Sesiones sintéticas por cookie (sin evidencia OIDC).
// Fixtures del owner con instantes explícitos. Barreras de transporte (sin esperas arbitrarias):
// se retiene una respuesta real del backend y se libera después; el contenido siempre es real.
const enabled=process.env.INNOVATECH_RECEPCION_BROWSER==='1';
const READER=[['inventario.leer','laboratorio']];
const RECEIVER=[['inventario.recibir','laboratorio'],['inventario.leer','laboratorio']];
const gate=(ms=20000)=>{let open;const opened=new Promise(r=>open=r);const timer=setTimeout(()=>open('timeout'),ms);return {opened,open:()=>{clearTimeout(timer);open('open');}};};

test('Fase 3.3 · reparación H1–H4 en navegador real',{skip:!enabled,timeout:420000},async t=>{
 const s=await startStack(t,'RRB');const db=recDb(s.owner,s.L);const W=s.W;
 const owner=s.owner,L=s.L;
 async function sku() {const id=randomUUID(),code='SKU-RRB-'+id.slice(0,8);await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture reparación 3.3 · SINTÉTICO','g',true)",[L,id,code]);return {id,code};}
 async function lot(skuId,expires='2099-12-31',code=null) {const id=randomUUID();await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,code??'LOTE-RRB-'+id.slice(0,8),expires]);return id;}
 async function warehouse() {const id=randomUUID(),code='ALMACEN-RRB-'+id.slice(0,8);await owner.query("INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,$2,$3,'Almacén fixture reparación 3.3')",[L,id,code]);return {id,code};}
 async function move(skuId,lotId,at,actorId,wh=W,q='1') {const id=randomUUID();await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason,created_at) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'fixture reparación 3.3',$8::timestamptz)",[L,id,skuId,lotId,wh,q,actorId,at]);return id;}
 const dbIds=async(where,args)=>(await owner.query(`SELECT id FROM stock_movements WHERE ${where} ORDER BY created_at DESC,id DESC`,args)).rows.map(r=>r.id);
 async function pick(page,code) {
  await page.getByLabel('Buscar material',{exact:true}).fill(code);await page.getByRole('button',{name:'Buscar',exact:true}).click();
  await page.getByRole('button',{name:`Elegir ${code}`,exact:true}).click();
 }
 const table=page=>page.getByRole('table',{name:'Movimientos',exact:true});
 // Identidad de cada fila: la cantidad del fixture es única por movimiento y se mapea a su id en
 // PostgreSQL; si la fila expone data-movement-id, debe coincidir con ese id.
 const byQuantity=new Map();
 async function move2(skuId,lotId,at,actorId,wh=W) {const q=`${byQuantity.size+1}.0001`;const id=await move(skuId,lotId,at,actorId,wh,q);byQuantity.set(`${q} g`,id);return id;}
 async function shown(page) {
  if(!await table(page).count()) return [];
  const rows=await table(page).locator('tbody tr').evaluateAll(rs=>rs.map(r=>({attr:r.getAttribute('data-movement-id'),cells:[...r.cells].map(c=>c.innerText.trim())})));
  return rows.map(r=>{const id=r.cells.map(c=>byQuantity.get(c)).find(Boolean)??'desconocido';if(r.attr) assert.equal(r.attr,id,'data-movement-id coincide con el fixture');return id;});
 }
 async function consult(page) {const done=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/inventario/movimientos');await page.getByRole('button',{name:'Consultar historial',exact:true}).click();await done;await table(page).or(page.getByText('Sin movimientos en este filtro.')).first().waitFor();}
 async function loadAllHistory(page) {
  for(let i=0;i<10&&await page.getByRole('button',{name:'Cargar movimientos anteriores',exact:true}).count();i++) {
   const done=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/inventario/movimientos');
   await page.getByRole('button',{name:'Cargar movimientos anteriores',exact:true}).click();await done;
  }
  return shown(page);
 }

 await t.test('H1 con solo inventario.leer se eligen material y almacén y se consulta el historial; no se puede registrar',async()=>{
  const who=await s.actor('LECTOR H1 NAVEGADOR 3.3',READER,10000);const page=who.page;
  const m=await sku();const l=await lot(m.id);const w2=await warehouse();
  const inW=[await move2(m.id,l,'2026-07-02T10:00:00Z',who.id,W),await move2(m.id,l,'2026-07-02T11:00:00Z',who.id,W)];
  const inW2=[await move2(m.id,l,'2026-07-02T12:00:00Z',who.id,w2.id)];
  await openReception(page);await pick(page,m.code);
  await page.getByLabel('Almacén del historial',{exact:true}).selectOption(W);await consult(page);
  assert.deepEqual(await shown(page),[...inW].reverse());
  await page.getByLabel('Almacén del historial',{exact:true}).selectOption(w2.id);await consult(page);
  assert.deepEqual(await shown(page),inW2);
  for(const label of ['Almacén de recepción','Cantidad recibida']) assert.equal(await page.getByLabel(label).count(),0,label);
  for(const name of ['Agregar línea','Revisar resumen','Confirmar recepción']) assert.equal(await page.getByRole('button',{name}).count(),0,name);
  await shot(page,'16-lector-historial.png');
  const r=await who.context.request.post(s.api('/inventario/recepciones'),{headers:s.writeHeaders(who,randomUUID()),data:{contract_version:'1',warehouse_id:W,reference:'MANIPULADA H1',lines:[{sku_id:m.id,lot_id:l,quantity:'1'}]}});
  assert.equal(r.status(),403);assert.deepEqual(await dbIds('lot_id=$1',[l]),[inW2[0],inW[1],inW[0]]);
 });

 await t.test('H2 cambiar material, almacén o fechas invalida resultados y cursor; una respuesta tardía no reemplaza la actual; la paginación coincide con PostgreSQL',async()=>{
  const who=await s.actor('LECTOR-RECEPTOR H2 NAVEGADOR 3.3',RECEIVER,10000);const page=who.page;
  const a=await sku(),b=await sku();const la=await lot(a.id),lb=await lot(b.id);const w2=await warehouse();
  const aIds=[];for(let i=0;i<12;i++) aIds.push(await move2(a.id,la,`2026-07-03T10:00:${String(i).padStart(2,'0')}.250000Z`,who.id));
  const bIds=[];for(let i=0;i<3;i++) bIds.push(await move2(b.id,lb,`2026-07-03T11:00:0${i}Z`,who.id));
  const aW2=[await move2(a.id,la,'2026-07-04T10:00:00Z',who.id,w2.id)];
  // A. Material: A con dos páginas; al cambiar a B no queda nada de A ni su cursor.
  await openReception(page);await pick(page,a.code);await consult(page);
  assert.equal((await shown(page)).length,10);
  await pick(page,b.code);
  assert.deepEqual((await shown(page)).filter(id=>aIds.includes(id)),[],'sin movimientos de A tras cambiar a B');
  assert.equal(await page.getByRole('button',{name:'Cargar movimientos anteriores',exact:true}).count(),0,'sin cursor de A');
  await consult(page);assert.deepEqual(await shown(page),[...bIds].reverse());
  assert.match(await page.getByRole('region',{name:'Historial de movimientos'}).innerText(),new RegExp(`Mostrando: ${b.code}`));
  // B. Almacén y rango de fechas.
  await pick(page,a.code);await consult(page);
  await page.getByLabel('Almacén del historial',{exact:true}).selectOption(w2.id);
  assert.deepEqual(await shown(page),[],'resultados invalidados al cambiar almacén');
  await consult(page);assert.deepEqual(await shown(page),aW2);
  await page.getByLabel('Almacén del historial',{exact:true}).selectOption('');
  await page.getByLabel('Historial desde',{exact:true}).fill('2026-07-04');await page.getByLabel('Historial hasta',{exact:true}).fill('2026-07-04');
  await consult(page);assert.deepEqual(await shown(page),aW2);
  await page.getByLabel('Historial desde',{exact:true}).fill('2026-07-03');
  assert.deepEqual(await shown(page),[],'resultados invalidados al cambiar fechas');
  await page.getByLabel('Historial desde',{exact:true}).fill('');await page.getByLabel('Historial hasta',{exact:true}).fill('');
  // D. Paginación completa sin cambiar filtros.
  await consult(page);assert.deepEqual(await loadAllHistory(page),await dbIds('sku_id=$1',[a.id]));
  // C. Respuesta tardía: se retiene la respuesta real de A, se consulta B, se libera A.
  const g=gate();let heldDone=null;
  const hold=async route=>{const u=new URL(route.request().url());if(u.searchParams.get('sku_id')===a.id&&!heldDone){const response=await route.fetch();heldDone=true;await g.opened;return route.fulfill({response});}return route.continue();};
  await page.route('**/api/v1/inventario/movimientos*',hold);
  try {
   await page.getByRole('button',{name:'Consultar historial',exact:true}).click();
   const late=page.waitForResponse(r=>new URL(r.url()).searchParams.get('sku_id')===a.id);
   await pick(page,b.code);await consult(page);assert.deepEqual(await shown(page),[...bIds].reverse());
   g.open();await late;
   await page.getByRole('region',{name:'Historial de movimientos'}).evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.deepEqual(await shown(page),[...bIds].reverse(),'la respuesta tardía de A no reemplaza a B');
   assert.match(await page.getByRole('region',{name:'Historial de movimientos'}).innerText(),new RegExp(`Mostrando: ${b.code}`));
  } finally {g.open();await page.unroute('**/api/v1/inventario/movimientos*',hold);}
  await shot(page,'17-historial-filtros.png');
 });

 await t.test('H3 elegir un día devuelve exactamente sus movimientos, con todas las fracciones y sin el día siguiente',async()=>{
  const who=await s.actor('LECTOR-RECEPTOR H3 NAVEGADOR 3.3',RECEIVER,10000);const page=who.page;
  const m=await sku();const l=await lot(m.id);
  await move2(m.id,l,'2026-08-15T05:59:59.999999Z',who.id);
  const start=await move2(m.id,l,'2026-08-15T06:00:00Z',who.id),half=await move2(m.id,l,'2026-08-16T05:59:59.500000Z',who.id),last=await move2(m.id,l,'2026-08-16T05:59:59.999999Z',who.id);
  await move2(m.id,l,'2026-08-16T06:00:00Z',who.id);
  await openReception(page);await pick(page,m.code);
  await page.getByLabel('Historial desde',{exact:true}).fill('2026-08-15');await page.getByLabel('Historial hasta',{exact:true}).fill('2026-08-15');
  await consult(page);assert.deepEqual(await shown(page),[last,half,start]);
  await shot(page,'18-historial-dia.png');
 });

 await t.test('H4 un lote vigente detrás de 200 vencidos se alcanza paginando, se recibe reutilizando su identidad; filtros y respuestas tardías no mezclan páginas',async()=>{
  const who=await s.actor('RECEPTOR H4 NAVEGADOR 3.3',RECEIVER,10000);const page=who.page;
  const m=await sku(),other=await sku();
  await owner.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) SELECT $1,gen_random_uuid(),$2,'VENCIDO-'||lpad(n::text,3,'0'),date '2000-01-01'+n FROM generate_series(1,200) n`,[L,m.id]);
  const valid=await lot(m.id,'2099-12-31','VIGENTE-H4');await lot(m.id,null,'SIN-FECHA-H4');
  const otherLots=[await lot(other.id,'2099-01-01','OTRO-1'),await lot(other.id,'2099-02-01','OTRO-2')];
  const expected=(await owner.query("SELECT id FROM stock_lots WHERE sku_id=$1 ORDER BY coalesce(expires_at,'infinity'::date),code,id",[m.id])).rows.map(r=>r.id);
  await openReception(page);await page.getByLabel('Almacén de recepción',{exact:true}).selectOption(W);await pick(page,m.code);
  const lots=page.getByRole('region',{name:`Lotes de ${m.code}`,exact:true});await lots.getByText(/Fecha del laboratorio/).waitFor();
  const codeToId=new Map((await owner.query('SELECT code,id FROM stock_lots WHERE sku_id=ANY($1::uuid[])',[[m.id,other.id]])).rows.map(r=>[r.code,r.id]));
  const idsOf=async loc=>(await loc.locator('tbody tr').evaluateAll(rs=>rs.map(r=>({attr:r.getAttribute('data-lot-id'),code:r.cells[1]?.innerText.trim()})))).map(r=>{const id=codeToId.get(r.code)??'desconocido';if(r.attr) assert.equal(r.attr,id);return id;});
  const rows=()=>idsOf(lots);
  assert.ok((await rows()).length<expected.length,'la primera página está acotada');
  for(let i=0;i<10&&await page.getByRole('button',{name:'Cargar más lotes',exact:true}).count();i++) {
   const done=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/inventario/recepcion/lotes');
   await page.getByRole('button',{name:'Cargar más lotes',exact:true}).click();await done;
  }
  assert.deepEqual(await rows(),expected);
  assert.match(await lots.innerText(),/No se puede recibir: vencido el 2000-01-02/);assert.match(await lots.innerText(),/No se puede recibir: sin fecha de vencimiento/);
  await page.getByRole('radio',{name:'Lote VIGENTE-H4',exact:true}).check();
  await page.getByLabel('Cantidad recibida',{exact:true}).fill('3');await page.getByRole('button',{name:'Agregar línea',exact:true}).click();
  await reviewReception(page,'REMISIÓN H4');
  const posted=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/recepciones');
  await page.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
  const key=(await posted).request().headers()['idempotency-key'];
  await page.getByRole('region',{name:'Comprobante de recepción',exact:true}).waitFor();
  assert.deepEqual(await db.receptionMovements(who.id,key),[{lot_id:valid,q:'3.0000'}]);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM stock_lots WHERE sku_id=$1',[m.id])).rows[0].n,202,'no se creó otro lote');
  await shot(page,'19-lote-tras-200-vencidos.png');
  // Respuesta tardía de "más lotes" de m tras cambiar a otro material: no se mezcla.
  await page.getByRole('button',{name:'Cerrar comprobante',exact:true}).click();
  const g=gate();let held=false;
  const hold=async route=>{const u=new URL(route.request().url());if(u.searchParams.get('sku_id')===m.id&&u.searchParams.get('cursor')&&!held){held=true;const response=await route.fetch();await g.opened;return route.fulfill({response});}return route.continue();};
  await page.route('**/api/v1/inventario/recepcion/lotes*',hold);
  try {
   await pick(page,m.code);await lots.getByText(/Fecha del laboratorio/).waitFor();
   const late=page.waitForResponse(r=>new URL(r.url()).searchParams.get('cursor')!==null);
   await page.getByRole('button',{name:'Cargar más lotes',exact:true}).click();
   await pick(page,other.code);
   const otherRegion=page.getByRole('region',{name:`Lotes de ${other.code}`,exact:true});await otherRegion.getByText(/Fecha del laboratorio/).waitFor();
   g.open();await late;
   await otherRegion.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.deepEqual(await idsOf(otherRegion),otherLots);
   assert.equal(await page.getByRole('region',{name:`Lotes de ${m.code}`}).count(),0);
  } finally {g.open();await page.unroute('**/api/v1/inventario/recepcion/lotes*',hold);}
 });

 // ── Concurrencia de paginación (P1–P5), lotes e historial ──────────────────────────────────────
 // Barrera de transporte: para las peticiones que cumplen `match`, obtiene la respuesta REAL del
 // backend y la retiene con una liberación propia por petición; cuenta peticiones y entregas. Se
 // desinstala siempre en finally. `until` solo espera a que ocurra un hecho observable (con límite).
 const until=async(fn,what,ms=10000)=>{const t0=Date.now();while(!fn()){if(Date.now()-t0>ms) throw new Error('timeout esperando '+what);await new Promise(r=>setTimeout(r,20));}};
 async function barrier(page,pattern,match) {
  const state={requests:[],held:[],delivered:0,hold:true,abortNext:false};
  const handler=async route=>{
   const u=new URL(route.request().url());
   if(!match(u)) return route.continue();
   state.requests.push({sku:u.searchParams.get('sku_id'),cursor:u.searchParams.get('cursor')});
   if(state.abortNext){state.abortNext=false;await route.abort('failed');state.delivered++;return;}
   const response=await route.fetch();
   if(state.hold) await new Promise(open=>state.held.push({sku:u.searchParams.get('sku_id'),open}));
   await route.fulfill({response});state.delivered++;
  };
  await page.route(pattern,handler);
  state.release=(pred=()=>true)=>{const out=state.held.filter(pred);state.held=state.held.filter(h=>!pred(h));out.forEach(h=>h.open());return out.length;};
  state.remove=async()=>{state.hold=false;state.release();await page.unroute(pattern,handler);};
  return state;
 }
 // Dos activaciones en la MISMA tarea de JavaScript: React no vuelve a pintar entre ambas, así que
 // un botón deshabilitado por estado no puede ser la defensa; debe serlo la exclusión síncrona.
 const doubleActivate=button=>button.evaluate(btn=>{btn.click();btn.click();});
 const lotRows=region=>region.locator('tbody tr').evaluateAll(r=>r.map(x=>x.getAttribute('data-lot-id')));
 const settle=loc=>loc.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));

 await t.test('P1–P5 lotes: dos activaciones con la respuesta retenida, continuación, fallo de transporte, cambio de consulta y liberación antigua',async()=>{
  const who=await s.actor('RECEPTOR CONCURRENCIA LOTES 3.3',RECEIVER,10000);const page=who.page;
  const m=await sku(),other=await sku();
  await owner.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) SELECT $1,gen_random_uuid(),$2,'P-'||lpad(n::text,3,'0'),date '2090-01-01'+n FROM generate_series(1,130) n`,[L,m.id]);
  await owner.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) SELECT $1,gen_random_uuid(),$2,'Q-'||lpad(n::text,3,'0'),date '2090-01-01'+n FROM generate_series(1,70) n`,[L,other.id]);
  const expected=async id=>(await owner.query("SELECT id FROM stock_lots WHERE sku_id=$1 ORDER BY coalesce(expires_at,'infinity'::date),code,id",[id])).rows.map(r=>r.id);
  const all=await expected(m.id),allOther=await expected(other.id);
  await openReception(page);await page.getByLabel('Almacén de recepción',{exact:true}).selectOption(W);
  const region=code=>page.getByRole('region',{name:`Lotes de ${code}`,exact:true});
  // Localizador estable: el texto del botón cambia a «Cargando…» mientras hay una página pendiente.
  const more=page.locator('[data-paginator="lotes"]');
  const firstPage=async code=>{await pick(page,code);await region(code).getByText(/Fecha del laboratorio/).waitFor();};
  const b=await barrier(page,'**/api/v1/inventario/recepcion/lotes*',u=>u.searchParams.has('cursor'));
  const report={};
  try {
   // P1. Dos activaciones con la respuesta real retenida.
   await firstPage(m.code);assert.deepEqual(await lotRows(region(m.code)),all.slice(0,50));
   await doubleActivate(more);
   await until(()=>b.held.length>=1,'respuesta retenida');await settle(region(m.code));
   b.release();await until(()=>b.delivered===b.requests.length,'entregas');await settle(region(m.code));
   const p1=await lotRows(region(m.code));
   report.p1={requests:b.requests.length,rows:p1.length,unique:new Set(p1).size};
   assert.equal(b.requests.length,1,`peticiones de la página 2: ${b.requests.length}; filas ${p1.length}, únicas ${new Set(p1).size}`);
   assert.deepEqual(p1,all.slice(0,100));
   // P2. Continuación hasta el final: coincide con PostgreSQL.
   b.hold=false;
   await more.click();await until(()=>b.delivered===b.requests.length&&b.requests.length===2,'página 3');await settle(region(m.code));
   const p2=await lotRows(region(m.code));report.p2={requests:b.requests.length,rows:p2.length,unique:new Set(p2).size};
   assert.deepEqual(p2,all);assert.equal(await more.count(),0);
   // P3. Fallo de transporte: se conservan filas y cursor; el reintento incorpora la página una vez.
   await firstPage(other.code);b.requests.length=0;b.delivered=0;b.abortNext=true;
   await more.click();await page.getByText(/No se pudo contactar al servidor/).waitFor();
   assert.deepEqual(await lotRows(region(other.code)),allOther.slice(0,50));assert.equal(await more.isDisabled(),false);
   await more.click();await until(()=>b.delivered===2,'reintento');await settle(region(other.code));
   const p3=await lotRows(region(other.code));report.p3={requests:b.requests.length,rows:p3.length,unique:new Set(p3).size};
   assert.deepEqual(p3,allOther);assert.equal(b.requests[0].cursor,b.requests[1].cursor,'se reintentó el mismo cursor');
   // P4 y P5. A retenida; cambio a B; B retenida; A termina (generación anterior) y no libera la
   // exclusión de B ni altera su página; una doble activación de B no genera otra petición.
   b.hold=true;
   await firstPage(m.code);b.requests.length=0;b.delivered=0;
   await more.click();await until(()=>b.held.some(h=>h.sku===m.id),'A retenida');
   await firstPage(other.code);
   await more.click();await until(()=>b.held.some(h=>h.sku===other.id),'B retenida');
   b.release(h=>h.sku===m.id);await until(()=>b.delivered===1,'A entregada');await settle(region(other.code));
   assert.deepEqual(await lotRows(region(other.code)),allOther.slice(0,50),'la respuesta antigua de A no altera B');
   await doubleActivate(more);await settle(region(other.code));
   report.p5={requests:b.requests.length};
   assert.equal(b.requests.length,2,`A y B, sin petición duplicada de B: ${JSON.stringify(b.requests.map(r=>r.sku===m.id?'A':'B'))}`);
   b.release();await until(()=>b.delivered===b.requests.length,'B entregada');await settle(region(other.code));
   const p4=await lotRows(region(other.code));report.p4={rows:p4.length,unique:new Set(p4).size};
   assert.deepEqual(p4,allOther);
  } finally {await b.remove();console.log('LOTES',JSON.stringify(report));}
  await shot(page,'20-lotes-concurrencia.png');
 });

 await t.test('P1–P5 historial: dos activaciones con la respuesta retenida, continuación, fallo de transporte, cambio de consulta y liberación antigua',async()=>{
  const who=await s.actor('LECTOR CONCURRENCIA HISTORIAL 3.3',READER,10000);const page=who.page;
  const a=await sku(),b2=await sku();const la=await lot(a.id),lb=await lot(b2.id);
  for(let i=0;i<25;i++) await move(a.id,la,`2026-07-10T10:00:${String(i).padStart(2,'0')}.123456Z`,who.id);
  for(let i=0;i<15;i++) await move(b2.id,lb,`2026-07-10T11:00:${String(i).padStart(2,'0')}.654321Z`,who.id);
  const allA=await dbIds('sku_id=$1',[a.id]),allB=await dbIds('sku_id=$1',[b2.id]);
  const rows=()=>table(page).locator('tbody tr').evaluateAll(r=>r.map(x=>x.getAttribute('data-movement-id')));
  const more=page.locator('[data-paginator="historial"]');
  const hist=page.getByRole('region',{name:'Historial de movimientos'});
  await openReception(page);
  const bar=await barrier(page,'**/api/v1/inventario/movimientos*',u=>u.searchParams.has('cursor'));
  const report={};
  try {
   // P1.
   await pick(page,a.code);await consult(page);assert.deepEqual(await rows(),allA.slice(0,10));
   await doubleActivate(more);
   await until(()=>bar.held.length>=1,'respuesta retenida');await settle(hist);
   bar.release();await until(()=>bar.delivered===bar.requests.length,'entregas');await settle(hist);
   const p1=await rows();report.p1={requests:bar.requests.length,rows:p1.length,unique:new Set(p1).size};
   assert.equal(bar.requests.length,1,`peticiones de la página 2: ${bar.requests.length}; filas ${p1.length}, únicas ${new Set(p1).size}`);
   assert.deepEqual(p1,allA.slice(0,20));
   // P2.
   bar.hold=false;
   await more.click();await until(()=>bar.delivered===bar.requests.length&&bar.requests.length===2,'página 3');await settle(hist);
   const p2=await rows();report.p2={requests:bar.requests.length,rows:p2.length,unique:new Set(p2).size};
   assert.deepEqual(p2,allA);assert.equal(await more.count(),0);
   // P3.
   await pick(page,b2.code);await consult(page);bar.requests.length=0;bar.delivered=0;bar.abortNext=true;
   await more.click();await page.getByText(/No se pudo contactar al servidor/).waitFor();
   assert.deepEqual(await rows(),allB.slice(0,10));assert.equal(await more.isDisabled(),false);
   await more.click();await until(()=>bar.delivered===2,'reintento');await settle(hist);
   const p3=await rows();report.p3={requests:bar.requests.length,rows:p3.length,unique:new Set(p3).size};
   assert.deepEqual(p3,allB);assert.equal(bar.requests[0].cursor,bar.requests[1].cursor);
   // P4 y P5.
   bar.hold=true;
   await pick(page,a.code);await consult(page);bar.requests.length=0;bar.delivered=0;
   await more.click();await until(()=>bar.held.some(h=>h.sku===a.id),'A retenida');
   await pick(page,b2.code);await consult(page);
   await more.click();await until(()=>bar.held.some(h=>h.sku===b2.id),'B retenida');
   bar.release(h=>h.sku===a.id);await until(()=>bar.delivered===1,'A entregada');await settle(hist);
   assert.deepEqual(await rows(),allB.slice(0,10),'la respuesta antigua de A no altera B');
   await doubleActivate(more);await settle(hist);
   report.p5={requests:bar.requests.length};
   assert.equal(bar.requests.length,2,`A y B, sin petición duplicada de B: ${JSON.stringify(bar.requests.map(r=>r.sku===a.id?'A':'B'))}`);
   bar.release();await until(()=>bar.delivered===bar.requests.length,'B entregada');await settle(hist);
   const p4=await rows();report.p4={rows:p4.length,unique:new Set(p4).size};
   assert.deepEqual(p4,allB);
  } finally {await bar.remove();console.log('HISTORIAL',JSON.stringify(report));}
  await shot(page,'21-historial-concurrencia.png');
 });
});
