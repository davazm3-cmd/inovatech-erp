import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startStack,origin} from './surtido-browser-stack.mjs';

// Diagnóstico del ARNÉS (no forma parte de `npm test`: sufijo .diagnostic.mjs). Opt-in:
// INNOVATECH_CUARENTENA_BROWSER=1. Demuestra de forma determinista el mecanismo de la intermitencia
// B07: un manejador de page.route que NO gestiona la ruta (ni continue, ni fulfill, ni abort) no la
// retiene de forma fiable; al retirar el interceptor, Playwright continúa la petición hacia la red.
// Contraste: con una barrera explícita y abort al liberar, la petición nunca llega al backend.
const enabled=process.env.INNOVATECH_CUARENTENA_BROWSER==='1';
const RESOLVER=[['inventario.resolver','laboratorio'],['ordenes.crear','solicitante_vinculado']];

test('Diagnóstico · ruta interceptada sin gestionar frente a ruta retenida con barrera',{skip:!enabled,timeout:240000},async t=>{
 const s=await startStack(t,'RTR');const {owner,runtime,config,L}=s;
 const {createDispatcher}=await import('../apps/api/src/dispatcher.js');
 const fixture=await s.actor('FIXTURE RTR',RESOLVER);const who=await s.actor('ADMIN RTR',RESOLVER,20000);const page=who.page;
 const m=await s.ownSku('1');const skuId=randomUUID(),code='SKU-RTR-'+skuId.slice(0,8);
 await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture RTR · SINTÉTICO','g',true)",[L,skuId,code]);
 async function criticalEvent() {
  const r=await s.reserve(fixture,[m.work()]);
  const base=(await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[L,r.order_id])).rows[0];
  const id=randomUUID();
  await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",
   [L,id,base.order_id,base.actor_id,base.operation_id,{...base.content,demand:[{...base.content.demand[0],category:'fija',lines:[],recipe_version:null,warnings:['empty_recipe_detected']}]}]);
  assert.equal((await createDispatcher(runtime,config,{eventIds:[id],batch:1,maxAttempts:1,onError:()=>{},consumers:{orden_enviada:[{name:'rtr',handle:async()=>{throw new Error('DEMANDA_CRITICA_VACIA: fixture RTR');}}]}}).tick()).quarantined,1);
  return id;
 }
 const panel=()=>page.getByRole('region',{name:'Resolución de demanda',exact:true});
 async function prepareAndReview(eventId) {
  await page.goto(`${origin}/inventario/cuarentena/${eventId}`);await page.getByRole('article',{name:`Evento ${eventId}`}).waitFor();
  await panel().getByRole('button',{name:'Preparar resolución',exact:true}).click();
  const d=page.getByRole('group',{name:'Borrador de resolución'});
  await d.getByLabel('Buscar SKU',{exact:true}).fill(code);await d.getByRole('button',{name:'Buscar',exact:true}).click();
  await d.getByRole('button',{name:`Añadir ${code}`}).click();await d.getByLabel(`Cantidad de ${code} en trabajo 1`).fill('1');
  await d.getByLabel('Motivo de la resolución').fill('diagnóstico RTR');await d.getByRole('button',{name:'Revisar resolución'}).click();
 }
 const opRow=async key=>(await owner.query('SELECT status FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,who.id,key])).rows[0]??null;
 const pattern='**/api/v1/inventario/resoluciones';
 const result={};

 await t.test('defecto: manejador que no gestiona la ruta + unroute → la petición llega al backend',async()=>{
  const ev=await criticalEvent();await prepareAndReview(ev);
  let held=null;const handler=async route=>{held=route.request();};
  await page.route(pattern,handler);
  await panel().getByRole('button',{name:'Autorizar resolución'}).click();
  const end1=Date.now()+10000;while(!held) {if(Date.now()>end1) throw new Error('no interceptada');await new Promise(r=>setTimeout(r,20));}
  const key=held.headers()['idempotency-key'];
  assert.equal(await opRow(key),null,'mientras el interceptor está activo, no llegó al backend');
  await page.unroute(pattern,handler);
  let row=null;const end2=Date.now()+10000;                          // espera acotada sobre una condición observable
  while(!(row=await opRow(key))&&Date.now()<end2) await new Promise(r=>setTimeout(r,50));
  result.defecto={clave:key,operacion_tras_unroute:row?.status??null};
  assert.equal(row?.status,'confirmed','al retirar el interceptor, Playwright continuó la petición no gestionada');
 });

 await t.test('corrección: barrera explícita y abort al liberar → nunca llega al backend, ni tras recargar',async()=>{
  const ev=await criticalEvent();await prepareAndReview(ev);
  let held=null,open;const gate=new Promise(r=>open=r);let settled;const done=new Promise(r=>settled=r);
  const handler=async route=>{held=route.request();try {await gate;await route.abort('failed').catch(()=>{});} finally {settled();}};
  await page.route(pattern,handler);
  try {
   await panel().getByRole('button',{name:'Autorizar resolución'}).click();
   const end1=Date.now()+10000;while(!held) {if(Date.now()>end1) throw new Error('no interceptada');await new Promise(r=>setTimeout(r,20));}
   await page.reload();await page.getByRole('article',{name:`Evento ${ev}`}).waitFor();
  } finally {open();await done;await page.unroute(pattern,handler);}
  const key=held.headers()['idempotency-key'];
  assert.equal(await opRow(key),null,'la petición retenida nunca llegó al backend');
  const rec=await who.context.request.get(s.api(`/inventario/resoluciones/operaciones/${key}`));
  assert.deepEqual([rec.status(),(await rec.json()).status],[202,'unknown']);
  result.correccion={clave:key,operacion:null,recuperacion:'unknown'};
 });
 console.log('DIAGNÓSTICO',JSON.stringify(result));
});
