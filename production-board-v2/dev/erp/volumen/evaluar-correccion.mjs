// Diagnóstico y puerta de aceptación: SOLO como hijo del arnés. Cualquier incumplimiento termina con código 1.
import {writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, config, nuevaApp, sesion, cliente, USERS, capturarOrden} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
import {poolRuntime} from '../../../apps/api/src/conexiones.js';

await exigirBaseDePrueba(owner, config.db.database);
const arg = key => {const i = process.argv.indexOf(key); return i < 0 ? null : process.argv[i + 1];};
const output = arg('--salida');
const rep=Number(arg('--repeticiones')??5), filtro=arg('--filtro')?new RegExp(arg('--filtro')):null;
if(!Number.isInteger(rep)||rep<1||rep>20)throw Error('repeticiones inválidas');
const mediana = xs => [...xs].sort((a,b) => a-b)[Math.floor(xs.length/2)];
const report = {commit: execFileSync('git', ['rev-parse','HEAD'], {encoding:'utf8'}).trim(), codigo_modificado: true,
  db: config.db.database, node: process.version, fecha: new Date().toISOString(), pool: config.db.max, fallas: [], lecturas: [], sql: [], omitidas: []};
const sourceRoot=new URL('../../../apps/api/src/',import.meta.url);
function archivos(path) {return readdirSync(path,{withFileTypes:true}).flatMap(x=>x.isDirectory()?archivos(join(path,x.name)):[join(path,x.name)]);}
report.fuentes=Object.fromEntries(archivos(fileURLToPath(sourceRoot)).map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
const query = pg.Client.prototype.query;
let captura = null;
pg.Client.prototype.query = function (...args) {
  const sql = typeof args[0] === 'string' ? args[0] : args[0]?.text, t = performance.now(), dest = captura;
  const p = query.apply(this, args);
  if (dest && p?.then) p.then(() => guardar(null), guardar);
  function guardar(e) {
    const ms = performance.now()-t;
    if (sql && (ms>50 || e)) dest.push({sha256: createHash('sha256').update(sql).digest('hex'), sql,
      ms: Math.round(ms), error: e?.code ?? (e ? 'CONEXION' : null),
      ...(process.argv.includes('--explicar') && /^\s*WITH\b/i.test(sql) ? {valores:args[1]??args[0]?.values??[]} : {})});
  }
  return p;
};
let app;
try {
  const start = performance.now(); app = await nuevaApp({calentarConexiones:true}); await app.ready();
  report.arranque_ms = Math.round(performance.now()-start);
  if (report.arranque_ms>8000) report.fallas.push('arranque >8s');
  const http = cliente(app), admin = await sesion('admin');
  const urls = [['/api/v1/inteligencia/salud',2000],['/api/v1/inventario/diferencias',4000],
    ['/api/v1/finanzas/rentabilidad/ordenes',1500],['/api/v1/inventario/consumo-up',1000],['/api/v1/tablero/ordenes.csv',30000]];
  for (const [url, presupuesto] of urls.filter(([url])=>!filtro||filtro.test(url))) {
    captura=[]; const tiempos=[], estados=[]; let result;
    for(let i=0;i<rep;i++) {const t=performance.now();result=await http.get(admin,url);tiempos.push(Math.round(performance.now()-t));estados.push(result.status);}
    const sql=captura; captura=null;report.sql.push({url, sentencias:sql});
    if(process.argv.includes('--explicar')) {
      const runtime=poolRuntime(config);
      try {
        const candidates=[...new Map(sql.filter(q=>q.valores).sort((a,b)=>b.ms-a.ms).map(q=>[q.sha256,q])).values()].slice(0,2);
        for(const q of candidates) {
          const connection=await runtime.connect();
          try {
            await connection.query('BEGIN READ ONLY');
            // Plazo exclusivo del diagnóstico aislado; el runtime conserva sus 10 s.
            if(process.argv.includes('--analizar'))await connection.query("SET LOCAL statement_timeout='120s'");
            const options=process.argv.includes('--analizar')?'ANALYZE, BUFFERS, FORMAT JSON':'FORMAT JSON';
            const explained=await connection.query(`EXPLAIN (${options}) ${q.sql}`,q.valores);
            q.plan=explained.rows[0]['QUERY PLAN'];
          } finally {await connection.query('ROLLBACK');connection.release();}
        }
      } finally {await runtime.end();}
    }
    const item={url,mediana_ms:mediana(tiempos),max_ms:Math.max(...tiempos),estados};report.lecturas.push(item);console.log(JSON.stringify(item));
    if(estados.some(s=>s!==200)||item.mediana_ms>presupuesto) report.fallas.push(url);
  }
  const antigua=await capturarOrden(http,await sesion('recepcion'),{patient:'Pendiente 400 días · SINTÉTICO'});
  const fixture=await owner.connect();
  try {
    await fixture.query('BEGIN');await fixture.query('SET LOCAL session_replication_role=replica');
    await fixture.query("UPDATE orders SET submitted_at=clock_timestamp()-interval '400 days' WHERE laboratory_id=$1 AND id=$2",[config.labId,antigua.orderId]);
    await fixture.query('COMMIT');
  } catch(e) {await fixture.query('ROLLBACK');throw e;} finally {fixture.release();}
  const target = Number((await owner.query('SELECT count(*) AS n FROM orders')).rows[0].n);
  const cutStart=performance.now();
  const cut = await http.post(admin,'/api/v1/tablero/ordenes/consultas',{});
  report.consulta_ordenes_ms=Math.round(performance.now()-cutStart);
  if(report.consulta_ordenes_ms>600)report.fallas.push('crear consulta de órdenes >600ms');
  if(cut.status!==201) report.fallas.push('crear consulta de órdenes');
  else {
    let cursor=null, total=0;const ids=new Set();
    do {
      const r=await http.get(admin,`/api/v1/tablero/ordenes?consulta_id=${cut.body.consulta_id}&limit=100${cursor?`&cursor=${cursor}`:''}`);
      if(r.status!==200) {report.fallas.push('recorrido órdenes');break;}
      total=r.body.total;for(const row of r.body.items) {if(ids.has(row.order_id))report.fallas.push('orden duplicada');ids.add(row.order_id);}
      cursor=r.body.next_cursor;
    }while(cursor);
    report.paginacion={total,obtenidas:ids.size,pendiente_400_dias:ids.has(antigua.orderId)};
    if(total!==ids.size)report.fallas.push('órdenes omitidas');
    if(!ids.has(antigua.orderId))report.fallas.push('pendiente de 400 días omitida');
  }
  const csv = await http.raw(admin,{url:'/api/v1/tablero/ordenes.csv'});
  report.csv={estado:csv.status,filas:Number(csv.headers['x-export-rows']),esperadas:target};
  if(csv.status!==200||report.csv.filas!==target)report.fallas.push('CSV incompleto');
  if (!process.argv.includes('--sin-carga')) {
  const profiles=['admin','coordinador','direccion','calidad','tecnico'], people=[];
  for(let i=0;i<20;i++) {
    const id=randomUUID(),profile=profiles[i%profiles.length];
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,id,`Rendimiento ${i+1} · SINTÉTICO`]);
    await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT laboratory_id,$2,role_id FROM user_roles WHERE laboratory_id=$1 AND user_id=$3',[config.labId,id,USERS[profile]]);
    people.push({s:await sesion(id),profile});
  }
  const board=['/api/v1/tablero/ordenes?dias_historial=60','/api/v1/produccion/unidades?dias_entregadas=30',
    '/api/v1/produccion/estructura','/api/v1/produccion/historial?dias=30','/api/v1/calidad/no-conformidades','/api/v1/inteligencia/operacional'];
  const allowed={};for(const p of profiles) {
    const person=people.find(x=>x.profile===p);allowed[p]=[];
    for(const url of board) {
      const probe=await http.get(person.s,url);
      if(probe.status===200)allowed[p].push(url);
      else if(probe.status!==403)throw Error(`No se puede determinar el recorrido ${p}: ${url} respondió ${probe.status}`);
    }
  }
  report.recorridos=allowed;
  report.carga=[];
  for(let i=0;i<3;i++) {
    const t=performance.now();const results=await Promise.all(people.flatMap(p=>allowed[p.profile].map(async url=>{
      const start=performance.now(),r=await http.get(p.s,url);return {estado:r.status,ms:performance.now()-start};
    })));
    const estados={};for(const r of results)estados[r.estado]=(estados[r.estado]??0)+1;
    const ms=Math.round(performance.now()-t),sorted=results.map(r=>r.ms).sort((a,b)=>a-b);
    const round={personas:20,sesiones:20,peticiones:results.length,ms,estados,p95_ms:Math.round(sorted[Math.ceil(sorted.length*.95)-1])};
    report.carga.push(round);console.log(JSON.stringify(round));
    if(results.some(r=>r.estado!==200)||ms>8000)report.fallas.push(`ráfaga ${i+1}`);
  }
  } else report.omitidas.push('carga concurrente');
  report.recursos_api={...process.resourceUsage(),final:process.memoryUsage()};
} catch(e) {report.fallas.push(String(e.message));}
finally {captura=null;pg.Client.prototype.query=query;await app?.close().catch(()=>{});await owner.end();}
if(output)writeFileSync(output,JSON.stringify(report,null,2));
console.log(JSON.stringify({fallas:report.fallas,arranque_ms:report.arranque_ms,csv:report.csv,paginacion:report.paginacion}));
process.exitCode=report.fallas.length?1:0;
