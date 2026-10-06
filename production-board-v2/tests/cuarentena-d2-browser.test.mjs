import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {startStack,origin} from './surtido-browser-stack.mjs';
import {evidenceRun} from './evidence-run.mjs';

// Deuda D2 · criterio K en NAVEGADOR REAL (Chromium) con backend y PostgreSQL reales. Opt-in:
// INNOVATECH_CUARENTENA_BROWSER=1. Sesiones sintéticas (no son evidencia OIDC). Los resultados del
// comando siempre son reales. En K2 y K3 el ARNÉS escribe la referencia local de recuperación
// (solo {actor, evento, clave}) para simular una recarga: la interfaz consulta al servidor.
const enabled=process.env.INNOVATECH_CUARENTENA_BROWSER==='1';
// Capturas por ejecución (tests/evidence-run.mjs): nunca en la carpeta histórica de la entrega original.
const run=evidenceRun('deuda-D2');
const RESOLVER=[['inventario.resolver','laboratorio'],['ordenes.crear','solicitante_vinculado']];

test('D2-K rechazos asociados, históricos no verificables y de otro evento en la interfaz',{skip:!enabled,timeout:300000},async t=>{
 const s=await startStack(t,'D2K');const {owner,runtime,config,L}=s;
 const {createDispatcher}=await import('../apps/api/src/dispatcher.js');
 const fixture=await s.actor('FIXTURE D2K',RESOLVER);const who=await s.actor('ADMIN D2K',RESOLVER,20000);const page=who.page;
 const m=await s.ownSku('1');
 const skuId=randomUUID(),skuCode='SKU-D2K-'+skuId.slice(0,8);
 await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture D2K · SINTÉTICO','g',true)",[L,skuId,skuCode]);
 const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE id=$1',[id])).rows[0].t;
 async function criticalEvent() {
  const r=await s.reserve(fixture,[m.work()]);
  const base=(await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[L,r.order_id])).rows[0];
  const id=randomUUID();
  await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",
   [L,id,base.order_id,base.actor_id,base.operation_id,{...base.content,demand:[{...base.content.demand[0],category:'fija',lines:[],recipe_version:null,warnings:['empty_recipe_detected']}]}]);
  assert.equal((await createDispatcher(runtime,config,{eventIds:[id],batch:1,maxAttempts:1,onError:()=>{},consumers:{orden_enviada:[{name:'d2k',handle:async()=>{throw new Error('DEMANDA_CRITICA_VACIA: fixture D2K');}}]}}).tick()).quarantined,1);
  return {id,workId:base.content.demand[0].work_id};
 }
 const panel=()=>page.getByRole('region',{name:'Resolución de demanda',exact:true});
 const association=()=>panel().locator('[data-association]').getAttribute('data-association');
 const openEvent=async id=>{await page.goto(`${origin}/inventario/cuarentena/${id}`);await page.getByRole('article',{name:`Evento ${id}`}).waitFor();};
 const remember=(eventId,key)=>page.evaluate(([actor,ev,k])=>localStorage.setItem(`innovatech.local-order-operation:resolucion:${actor}:${ev}`,JSON.stringify({actor_id:actor,event_id:ev,command:'autorizarYReanudar',operation_id:k,created_at:new Date().toISOString()})),[who.id,eventId,key]);
 const stored=async key=>(await owner.query('SELECT result,request_hash FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,who.id,key])).rows[0];

 await t.test('K1 rechazo nuevo asociado al evento abierto (recorrido real de la interfaz)',async()=>{
  const ev=await criticalEvent();await openEvent(ev.id);
  await panel().getByRole('button',{name:'Preparar resolución',exact:true}).click();
  const draft=page.getByRole('group',{name:'Borrador de resolución'});
  await draft.getByLabel('Buscar SKU',{exact:true}).fill(skuCode);await draft.getByRole('button',{name:'Buscar',exact:true}).click();
  await draft.getByRole('button',{name:`Añadir ${skuCode}`}).click();await draft.getByLabel(`Cantidad de ${skuCode} en trabajo 1`).fill('1');
  await draft.getByLabel('Motivo de la resolución').fill('motivo K1');await draft.getByRole('button',{name:'Revisar resolución'}).click();
  // El estado cambia antes del envío: otra autorización real por API.
  const r=await fixture.context.request.post(s.api('/inventario/resoluciones'),{headers:s.writeHeaders(fixture,randomUUID()),data:{contract_version:'2',event_id:ev.id,expected_state_token:await tokenOf(ev.id),authorized_demand:[{work_id:ev.workId,lines:[{sku_id:skuId,quantity:'1',unit:'g'}]}],reason:'fixture K1'}});
  assert.equal(r.status(),200);
  let key=null;page.on('request',q=>{if(q.method()==='POST'&&new URL(q.url()).pathname==='/api/v1/inventario/resoluciones') key=q.headers()['idempotency-key'];});
  await panel().getByRole('button',{name:'Autorizar resolución'}).click();
  await panel().locator('[data-outcome="rechazada"]').waitFor();
  assert.equal(await association(),'registrada');
  assert.ok((await panel().innerText()).includes(`Rechazo asociado al evento solicitado ${ev.id}.`));
  assert.equal((await stored(key)).result.event_id,ev.id,'oráculo en PostgreSQL');
  await run.shot(page,'K1-rechazo-asociado.png');
 });

 await t.test('K2 rechazo histórico sin evento: no verificable, resultado y huella intactos',async()=>{
  const ev=await criticalEvent();const key=randomUUID();
  const body={contract_version:'2',event_id:ev.id,expected_state_token:await tokenOf(ev.id),authorized_demand:[{work_id:ev.workId,lines:[]}],reason:'histórico K2'};
  const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');   // huella opaca del fixture; no se reproduce aquí
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'autorizarYReanudar',$4,'rejected',422,$5)",
   [L,who.id,key,hash,{code:'RESOLUCION_INCONSISTENTE',message:'RESOLUCION_INCONSISTENTE: histórico',operation_id:key}]);
  const before=await stored(key);
  await openEvent(ev.id);await remember(ev.id,key);await page.reload();await page.getByRole('article',{name:`Evento ${ev.id}`}).waitFor();
  await panel().locator('[data-outcome="rechazada"]').waitFor();
  assert.equal(await association(),'no_verificable');
  assert.ok((await panel().innerText()).includes('Rechazo histórico: su asociación con un evento no pudo verificarse; no se atribuye a este evento.'));
  assert.ok(!(await panel().innerText()).includes('Rechazo asociado'));
  assert.deepEqual(await stored(key),before);
  await run.shot(page,'K2-historico-no-verificable.png');
 });

 await t.test('K3 resultado asociado a OTRO evento: no se atribuye al evento abierto ni se continúa en silencio',async()=>{
  const a=await criticalEvent(),b=await criticalEvent();const key=randomUUID();
  const r=await who.context.request.post(s.api('/inventario/resoluciones'),{headers:s.writeHeaders(who,key),data:{contract_version:'2',event_id:b.id,expected_state_token:await tokenOf(b.id),authorized_demand:[{work_id:b.workId,lines:[]}],reason:'rechazo real para B'}});
  assert.equal(r.status(),422);assert.equal((await stored(key)).result.event_id,b.id);
  await openEvent(a.id);await remember(a.id,key);await page.reload();await page.getByRole('article',{name:`Evento ${a.id}`}).waitFor();
  await panel().locator('[data-outcome="rechazada"]').waitFor();
  assert.equal(await association(),'otro_evento');
  const text=await panel().innerText();
  assert.ok(text.includes(`corresponde a otro evento (${b.id}); no pertenece al evento abierto`));assert.ok(!text.includes('Rechazo asociado al evento solicitado'));
  await panel().getByRole('button',{name:'Entendido: preparar una intención nueva para este evento'}).waitFor();
  assert.equal(await panel().getByRole('button',{name:'Preparar otra intención',exact:true}).count(),0,'sin continuación silenciosa');
  await run.shot(page,'K3-otro-evento.png');
 });
});
