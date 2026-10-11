// Primeras lecturas por HTTP nativo, con pool precalentado como en el arranque habitual.
// No ejecutar en paralelo con otros benchmarks. Cada recurso abre una aplicación
// nueva; no se calientan lecturas de negocio antes de su primera medición.
import {request} from 'node:http';
import {randomUUID,createHash} from 'node:crypto';
import {writeFileSync,readFileSync} from 'node:fs';
import {owner,config,nuevaApp,sesion,cliente,capturarOrden} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';
const args=process.argv.slice(2),op=(name,def)=>args.includes(name)?args[args.indexOf(name)+1]:def;
const output=op('--resultado',null),repeat=Number(op('--repeticiones','5'));
if(!output||!Number.isInteger(repeat)||repeat<1||repeat>20)throw new Error('--resultado requerido; --repeticiones de 1 a 20');
await exigirBaseDePrueba(owner,config.db.database);
const report={base:config.db.database,node:process.version,fecha:new Date().toISOString(),protocolo:'HTTP nativo, primera lectura de negocio de cada aplicación; no certifica disco físicamente frío',lecturas:[],fallos:[]};
report.fuentes=Object.fromEntries(['generar.mjs','repartir.mjs','repartir.sql','verificar-anual.mjs','verificar-lecturas.mjs'].map(name=>
  [name,createHash('sha256').update(readFileSync(new URL(name,import.meta.url))).digest('hex')]));
function call(base,s,path,body){return new Promise((resolve,reject)=>{
  const data=body===undefined?null:JSON.stringify(body),start=performance.now();
  const req=request(base+path,{method:data===null?'GET':'POST',headers:{connection:'close',cookie:`innovatech_session=${s.token}`,origin:config.origin,
    'x-csrf-token':s.csrf,...(data===null?{}:{'content-type':'application/json','idempotency-key':randomUUID(),'content-length':Buffer.byteLength(data)})}},res=>{
    const chunks=[];res.on('data',d=>chunks.push(d));res.on('error',reject);res.on('end',()=>{
      try{const bytes=Buffer.concat(chunks);resolve({status:res.statusCode,ms:performance.now()-start,bytes:bytes.length,body:JSON.parse(bytes)});}catch(e){reject(e);}
    });
  });
  req.setTimeout(30000,()=>req.destroy(new Error('Plazo del cliente de prueba agotado')));req.on('error',reject);req.end(data);
});}
let app;
try{
  const admin=await sesion('admin');
  for(const [path,budget,body,pagePath] of [
    ['/api/v1/inteligencia/salud',2000],
    ['/api/v1/produccion/resumen',2000],
    ['/api/v1/produccion/tablero/consultas',2000,{},'/api/v1/produccion/tablero'],
    ['/api/v1/tablero/ordenes/consultas',600,{},'/api/v1/tablero/ordenes'],
    ['/api/v1/inventario/diferencias',4000],
    ['/api/v1/finanzas/rentabilidad/ordenes',1500],
    ['/api/v1/inventario/consumo-up',1000],
  ]){
    const start=performance.now();app=await nuevaApp({calentarConexiones:true});const base=await app.listen({host:'127.0.0.1',port:0});
    const item={recurso:path,presupuesto_ms:budget,arranque_ms:performance.now()-start,medidas:[]};
    if(item.arranque_ms>8000)report.fallos.push(`${path}: arranque >8000 ms`);
    for(let i=0;i<repeat;i++){
      const r=await call(base,admin,path,body);item.medidas.push({estado:r.status,ms:r.ms,bytes:r.bytes,...(r.status>=400?{codigo:r.body.code}: {})});
      if(r.status!==(body===undefined?200:201)||r.ms>budget)report.fallos.push(`${path}: lectura ${i+1} incumple`);
      if(pagePath&&r.status===201){
        const p=await call(base,admin,`${pagePath}?consulta_id=${r.body.consulta_id}&limit=50`);
        if(p.status!==200||p.body.items.length>50)report.fallos.push(`${path}: página inválida`);
        item.total=p.body.total;
      }
    }
    report.lecturas.push(item);console.log(JSON.stringify(item));await app.close();app=null;
  }
  app=await nuevaApp({calentarConexiones:true});const base=await app.listen({host:'127.0.0.1',port:0}),http=cliente(app);
  const old=await capturarOrden(http,await sesion('recepcion'),{patient:'Anual · pendiente de 400 días · SINTÉTICO'});
  const c=await owner.connect();
  try{await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
    await c.query("UPDATE orders SET submitted_at=transaction_timestamp()-interval '400 days' WHERE laboratory_id=$1 AND id=$2",[config.labId,old.orderId]);
    await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  const cut=await call(base,admin,'/api/v1/tablero/ordenes/consultas',{});
  if(cut.status!==201)throw new Error(`Corte anual: ${cut.status}`);
  const expected=(await owner.query(`SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND((a.delivered_at IS NULL AND a.cancelled_at IS NULL)OR coalesce(a.delivered_at,a.cancelled_at)>transaction_timestamp()-interval '60 days')
    ORDER BY o.submitted_at DESC,o.id`,[config.labId])).rows.map(x=>x.id);
  const ids=[];let cursor=null,total;
  do{const p=await call(base,admin,`/api/v1/tablero/ordenes?consulta_id=${cut.body.consulta_id}&limit=50${cursor?'&cursor='+cursor:''}`);
    if(p.status!==200)throw new Error(`Página anual: ${p.status}`);
    total=p.body.total;ids.push(...p.body.items.map(x=>x.order_id));cursor=p.body.next_cursor;
  }while(cursor);
  report.paginacion={total,recuperadas:ids.length,unicas:new Set(ids).size,pendiente_400_dias:ids.includes(old.orderId),orden_del_oraculo:JSON.stringify(ids)===JSON.stringify(expected)};
  if(total!==ids.length||new Set(ids).size!==ids.length||!report.paginacion.pendiente_400_dias||!report.paginacion.orden_del_oraculo)report.fallos.push('Paginación anual incompleta o fuera de orden');
}catch(e){report.fallos.push(e.message);}
finally{await app?.close().catch(()=>{});await owner.end();report.aprobado=report.fallos.length===0;writeFileSync(output,JSON.stringify(report,null,2),{mode:0o600});}
if(!report.aprobado)process.exitCode=1;
