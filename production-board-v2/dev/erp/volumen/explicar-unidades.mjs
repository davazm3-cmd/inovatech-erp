// Costo aislado de la lista de unidades del tablero (plan P7, sprint 0 día 2): EXPLAIN (ANALYZE, BUFFERS) de la
// sentencia real con y sin detalle de entregadas, en BEGIN…ROLLBACK con el rol de ejecución de la API, tres repeticiones.
// Solo como hijo del arnés sobre una copia sintética. No escribe nada.
import pg from 'pg';
import {writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {owner,config} from '../../../apps/api/test-erp/helpers.js';
import {listaUnidades} from '../../../apps/api/src/modulos/produccion.js';
import {exigirBaseDePrueba} from './comun.mjs';
import {poolRuntime} from '../../../apps/api/src/conexiones.js';
const arg=(key,def)=>{const i=process.argv.indexOf(key);return i<0?def:process.argv[i+1];};
const output=arg('--resultado',null),repeticiones=Number(arg('--repeticiones','3'));
if(!output||!Number.isInteger(repeticiones)||repeticiones<1||repeticiones>10)throw Error('Opciones inválidas');
await exigirBaseDePrueba(owner,config.db.database);await owner.end();
const runtime=poolRuntime(config);
const report={commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),base:config.db.database,fecha:new Date().toISOString(),variantes:{},fallos:[]};
try{
  for(const detalle of [true,false]){
    const nombre=detalle?'con_detalle_entregadas':'sin_detalle_entregadas';
    // 1) Capturar la sentencia real que ejecuta listaUnidades (texto y parámetros), sin usar su resultado.
    const c=await runtime.connect();let capturada=null;
    try{
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const original=c.query.bind(c);
      c.query=(...args)=>{const q=args[0];if(typeof q==='object'&&typeof q.name==='string'&&q.name.startsWith('produccion-lista-unidades'))capturada={name:q.name,text:q.text,values:args[1]??q.values};return original(...args);};
      const filas=(await listaUnidades(c,{...config},30,{detalleEntregadas:detalle})).rows.length;
      await c.query('ROLLBACK');
      if(!capturada)throw Error('No se capturó la sentencia de la lista de unidades');
      report.variantes[nombre]={sentencia:capturada.name,filas,explicaciones:[]};
    }finally{c.release();}
    // 2) EXPLAIN (ANALYZE, BUFFERS) de esa sentencia, repeticiones en transacciones separadas, con el plan genérico como la API.
    for(let i=0;i<repeticiones;i++){
      const e=await runtime.connect();
      try{
        await e.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        await e.query('SET LOCAL plan_cache_mode = force_generic_plan');
        const plan=(await e.query({text:'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+capturada.text,values:capturada.values})).rows[0]['QUERY PLAN'][0];
        const raiz=plan.Plan;
        report.variantes[nombre].explicaciones.push({planning_ms:plan['Planning Time'],execution_ms:plan['Execution Time'],
          shared_hit:raiz['Shared Hit Blocks'],shared_read:raiz['Shared Read Blocks'],temp_read:raiz['Temp Read Blocks'],temp_written:raiz['Temp Written Blocks'],
          filas_plan:raiz['Actual Rows'],nodo_raiz:raiz['Node Type'],...(i===0?{plan}:{})});
        await e.query('ROLLBACK');
      }catch(err){report.fallos.push(`${nombre} ${i+1}: ${err.message}`);await e.query('ROLLBACK').catch(()=>{});}
      finally{e.release();}
    }
    const xs=report.variantes[nombre].explicaciones.map(x=>x.execution_ms).sort((a,b)=>a-b);
    report.variantes[nombre].execution_ms_mediana=xs.length?xs[Math.floor((xs.length-1)/2)]:null;
  }
}catch(e){report.fallos.push(e.message);}
finally{await runtime.end();report.aprobado=report.fallos.length===0;writeFileSync(output,JSON.stringify(report,null,2),{mode:0o600});
  console.log(JSON.stringify(Object.fromEntries(Object.entries(report.variantes).map(([k,v])=>[k,{filas:v.filas,execution_ms:v.explicaciones.map(x=>Math.round(x.execution_ms))}]))),report.fallos);}
if(!report.aprobado)process.exitCode=1;
