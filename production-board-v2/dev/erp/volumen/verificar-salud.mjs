// Ejecutar exclusivamente como hijo de entorno-prueba.mjs, sobre datos sintéticos.
// Mide evaluaciones sin caché, reutilización y un cambio confirmado con veinte
// identidades/sesiones distintas. No genera un año representativo ni mide AWS.
// Uso: node dev/erp/volumen/verificar-salud.mjs --salida /tmp/salud.json
import {writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner,config,nuevaApp,cliente,sesion,USERS} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';

await exigirBaseDePrueba(owner,config.db.database);
const args=process.argv.slice(2),output=args[args.indexOf('--salida')+1];
if(!args.includes('--salida')||!output||output.startsWith('--'))throw Error('--salida obligatorio');
const report={fecha:new Date().toISOString(),base:config.db.database,node:process.version,
 objetivo_ms:2000,personas:20,sesiones:20,frio:'caché de Salud vacía; no se vacía la caché de PostgreSQL ni del sistema operativo',rondas:[],fallas:[]};
let app,contador=null,corregida=null;
const original=pg.Client.prototype.query;
pg.Client.prototype.query=function(...a){
 const sql=typeof a[0]==='string'?a[0]:a[0]?.text;
 if(contador&&sql?.startsWith('SELECT public.health_custody_valid'))contador.evaluaciones++;
 return original.apply(this,a);
};
const url='/api/v1/inteligencia/salud';
const brecha=r=>r.body?.brechas?.find(x=>x.id==='salidas_sin_tecnico')?.conteo;
async function abrir(){
 await app?.close();const start=performance.now();
 app=await nuevaApp({calentarConexiones:true});await app.ready();
 const ms=Math.round(performance.now()-start);report.arranques_ms??=[];report.arranques_ms.push(ms);
 if(ms>8000)report.fallas.push('arranque >8s');
 return cliente(app);
}
async function medir(http,sessions,nombre,antes){
 contador={evaluaciones:0};
 const resultados=await Promise.all(sessions.map(async s=>{
  const start=performance.now(),r=await http.get(s,url);
  return {estado:r.status,ms:Math.round(performance.now()-start),
   ...(antes===undefined?{}:{actual:brecha(r)===antes-1})};
 }));
 const tiempos=resultados.map(x=>x.ms).sort((a,b)=>a-b);
 const item={nombre,resultados,evaluaciones:contador.evaluaciones,
  p95_ms:tiempos[Math.ceil(tiempos.length*.95)-1],max_ms:tiempos.at(-1),errores:resultados.filter(x=>x.estado!==200).length};
 contador=null;report.rondas.push(item);console.log(JSON.stringify(item));
 if(item.errores||item.p95_ms>report.objetivo_ms||resultados.some(x=>x.actual===false))report.fallas.push(nombre);
 if(item.evaluaciones!==(nombre.includes('reutilizado')?0:1))report.fallas.push(nombre+': no comparte una evaluación');
}
async function corregir(){
 const c=await owner.connect();
 try{
  await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
  corregida=(await c.query(`SELECT id,technician_staff_id FROM production_unit_events WHERE laboratory_id=$1 AND type='salida'
    AND technician_staff_id IS NULL AND from_station_id IS NOT NULL ORDER BY at DESC,id DESC LIMIT 1 FOR UPDATE`,[config.labId])).rows[0];
  if(!corregida)throw Error('Falta salida sintética sin técnico');
  const {id}=(await c.query('SELECT id FROM staff_members WHERE laboratory_id=$1 ORDER BY id LIMIT 1',[config.labId])).rows[0]??{};
  if(!id)throw Error('Falta técnico sintético');
  await c.query('UPDATE production_unit_events SET technician_staff_id=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,corregida.id,id]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
async function restaurar(){
 if(!corregida)return;
 const c=await owner.connect();
 try{
  await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
  await c.query('UPDATE production_unit_events SET technician_staff_id=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,corregida.id,corregida.technician_staff_id]);
  await c.query('COMMIT');corregida=null;
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
try{
 report.volumen=(await owner.query(`SELECT (SELECT count(*)::int FROM orders WHERE laboratory_id=$1) AS ordenes,
  (SELECT count(*)::int FROM production_units WHERE laboratory_id=$1) AS unidades,
  (SELECT count(*)::int FROM production_unit_events WHERE laboratory_id=$1) AS eventos`,[config.labId])).rows[0];
 const sessions=[];
 for(let i=0;i<20;i++){
  const id=randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,id,`Salud ${i+1} · SINTÉTICO`]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT laboratory_id,$2,role_id FROM user_roles WHERE laboratory_id=$1 AND user_id=$3',[config.labId,id,USERS.admin]);
  sessions.push(await sesion(id));
 }
 for(let i=1;i<=3;i++)await medir(await abrir(),[sessions[0]],`primera-${i}`);
 for(let i=1;i<=2;i++){
  const http=await abrir();
  await medir(http,sessions,`frio-20-${i}`);
  await medir(http,sessions,`reutilizado-20-${i}`);
  const before=await http.get(sessions[0],url);
  if(before.status!==200||!Number.isInteger(brecha(before)))throw Error('Falta conteo previo');
  await corregir();
  await medir(http,sessions,`corregido-20-${i}`,brecha(before));
  await restaurar();
 }
}catch(e){report.fallas.push(e.message);console.error(e);}
finally{
 contador=null;pg.Client.prototype.query=original;
 try{await restaurar();}catch(e){report.fallas.push('Restauración sintética: '+e.message);}
 await app?.close();await owner.end();
 report.recursos_api={...process.resourceUsage(),final:process.memoryUsage()};
 writeFileSync(output,JSON.stringify(report,null,2));
}
console.log(JSON.stringify({fallas:report.fallas}));process.exitCode=report.fallas.length?1:0;
