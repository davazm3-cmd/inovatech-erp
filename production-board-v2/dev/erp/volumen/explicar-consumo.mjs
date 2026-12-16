// Consumo por UP, consulta de unidades (plan P7, sprint 4a): paridad fila a fila entre la forma correlacionada anterior y
// la forma por conjuntos, y EXPLAIN (ANALYZE, BUFFERS) de ambas, con el rol de ejecución de la API, en la misma
// instantánea, para las dos ramas de la proyección de materiales y varios filtros. Solo como hijo del arnés sobre una
// copia sintética (clonar-evidencia). No escribe nada.
import pg from 'pg';
import {writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {owner,config} from '../../../apps/api/test-erp/helpers.js';
import {unidadesConsumoSql} from '../../../apps/api/src/dominio/consumo-unidades.js';
import {proyeccionMaterialValida} from '../../../apps/api/src/dominio/inventarios.js';
import {exigirBaseDePrueba} from './comun.mjs';
import {poolRuntime} from '../../../apps/api/src/conexiones.js';
const arg=(key,def)=>{const i=process.argv.indexOf(key);return i<0?def:process.argv[i+1];};
const output=arg('--resultado',null),repeticiones=Number(arg('--repeticiones','3'));
if(!output||!Number.isInteger(repeticiones)||repeticiones<1||repeticiones>10)throw Error('Opciones inválidas');
await exigirBaseDePrueba(owner,config.db.database);await owner.end();
const runtime=poolRuntime(config);
const report={commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),base:config.db.database,fecha:new Date().toISOString(),
  proyeccion_valida:null,casos:{},fallos:[]};
const casos={activas:['activas',30,null],todas:['todas',30,null],activas_q:['activas',30,'%UP-1%']};
const mediana=xs=>{const s=[...xs].sort((a,b)=>a-b);return s.length?s[Math.floor((s.length-1)/2)]:null;};
try{
  const c=await runtime.connect();
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    report.proyeccion_valida=await proyeccionMaterialValida(c,config.labId);
    for(const proyeccionD20 of [...new Set([report.proyeccion_valida,false])]){
      for(const [nombre,[estado,dias,patron]] of Object.entries(casos)){
        const clave=`${nombre}${proyeccionD20?'_d20':'_directo'}`,params=[config.labId,estado,dias,patron,config.laboratoryTimezone];
        const vieja=(await c.query(unidadesConsumoSql({proyeccionD20,porConjuntos:false}),params)).rows;
        const nueva=(await c.query(unidadesConsumoSql({proyeccionD20,porConjuntos:true}),params)).rows;
        let diferencias=0,primera=null;
        if(vieja.length!==nueva.length)diferencias=Math.abs(vieja.length-nueva.length);
        for(let i=0;i<Math.min(vieja.length,nueva.length);i++)if(!isDeepStrictEqual(vieja[i],nueva[i])){diferencias++;primera??={i,vieja:vieja[i],nueva:nueva[i]};}
        const estados={};for(const r of nueva)estados[r.materials_status]=(estados[r.materials_status]??0)+1;
        report.casos[clave]={filas_vieja:vieja.length,filas_nueva:nueva.length,diferencias,primera,estados,explicaciones:{}};
        if(diferencias)report.fallos.push(`${clave}: ${diferencias} filas distintas`);
        for(const porConjuntos of [false,true]){
          const xs=[];
          for(let i=0;i<repeticiones;i++){
            await c.query('SAVEPOINT e');
            const plan=(await c.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+unidadesConsumoSql({proyeccionD20,porConjuntos}),params)).rows[0]['QUERY PLAN'][0];
            await c.query('ROLLBACK TO SAVEPOINT e');
            xs.push({planning_ms:plan['Planning Time'],execution_ms:plan['Execution Time'],shared_hit:plan.Plan['Shared Hit Blocks'],shared_read:plan.Plan['Shared Read Blocks'],
              ...(i===0&&nombre==='activas'?{plan}:{})});
          }
          report.casos[clave].explicaciones[porConjuntos?'conjuntos':'correlacionada']={execution_ms_mediana:mediana(xs.map(x=>x.execution_ms)),repeticiones:xs};
        }
      }
    }
    await c.query('ROLLBACK');
  }finally{c.release();}
}catch(e){report.fallos.push(e.message);}
finally{await runtime.end();report.aprobado=report.fallos.length===0;writeFileSync(output,JSON.stringify(report,null,2),{mode:0o600});
  console.log(JSON.stringify(Object.fromEntries(Object.entries(report.casos).map(([k,v])=>[k,{filas:v.filas_nueva,diferencias:v.diferencias,
    correlacionada_ms:Math.round(v.explicaciones.correlacionada?.execution_ms_mediana??-1),conjuntos_ms:Math.round(v.explicaciones.conjuntos?.execution_ms_mediana??-1)}]))),report.fallos);}
if(!report.aprobado)process.exitCode=1;
