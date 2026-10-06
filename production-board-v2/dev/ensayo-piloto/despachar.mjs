// Operador: procesamiento DIRIGIDO del evento de UNA orden con el consumidor real (nunca el dispatcher general).
//   node dev/ensayo-piloto/despachar.mjs --orden <order_id> --modo cuarentena   (hasta 5 intentos: política real)
//   node dev/ensayo-piloto/despachar.mjs --orden <order_id> --modo procesar     (un intento tras autorizar)
// Costura declarada: backoffSeconds 0 para no esperar el backoff real entre intentos (como en la suite V).
import pg from 'pg';
import {localConfig,ownerDb} from '../../apps/api/src/config.js';
import {createDispatcher,defaultConsumers} from '../../apps/api/src/dispatcher.js';
const a=process.argv.slice(2),arg=n=>{const i=a.indexOf('--'+n);return i>=0?a[i+1]:null;};
const order=arg('orden'),mode=arg('modo');
if(!/^[0-9a-f-]{36}$/.test(order||'')||!['cuarentena','procesar'].includes(mode)) {console.error('uso: --orden <uuid> --modo cuarentena|procesar');process.exit(2);}
const config=localConfig();const owner=new pg.Pool(ownerDb(config)),runtime=new pg.Pool({...config.db,max:2});
try {
 const ev=(await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada' ORDER BY sequence DESC LIMIT 1",[config.labId,order])).rows[0];
 if(!ev) throw new Error('la orden no tiene evento orden_enviada');
 const state=async()=>(await owner.query(`SELECT attempt_count,quarantined_at IS NOT NULL AS cuarentena,published_at IS NOT NULL AS publicado,selected_resolution_version,
  left(coalesce(last_error,''),40) AS error,(SELECT count(*)::int FROM stock_reservations r WHERE r.source_event_id=e.id) AS reservas FROM business_events e WHERE id=$1`,[ev.id])).rows[0];
 const ticks=[];
 for(let i=0;i<(mode==='cuarentena'?5:1);i++) {
  const s=await createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,consumers:defaultConsumers,maxAttempts:5,backoffSeconds:0,onError:()=>{}}).tick();
  ticks.push({intento:i+1,resumen:s,estado:await state()});
  if(mode==='cuarentena'&&s.quarantined) break;
 }
 console.log(JSON.stringify({evento:ev.id,modo:mode,ticks},null,1));
} finally {await owner.end();await runtime.end();}
