// Node --import: sólo instrumenta el proceso API del verificador aislado.
import {writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {crearPerfilMemoria} from './perfil-memoria.mjs';

const salida=process.env.ERP_DIAG_MEM_RESULT;
if(process.argv[1]?.endsWith('/api-concurrente.mjs')&&salida?.startsWith('/private/tmp/')){
  const {default:pg}=await import('pg');
  const perfil=crearPerfilMemoria();
  const original=pg.Client.prototype.query;
  pg.Client.prototype.query=function(...args){
    const inicioConsulta=performance.now();
    const promesa=original.apply(this,args);
    const sql=typeof args[0]==='string'?args[0]:args[0]?.text;
    return perfil.observar(this,sql,args[1]??args[0]?.values,promesa,inicioConsulta);
  };
  const timer=setInterval(()=>perfil.muestrear(),50);timer.unref();
  process.once('exit',()=>{
    clearInterval(timer);
    try{writeFileSync(salida,JSON.stringify(perfil.informe()),{flag:'wx',mode:0o600});}
    catch(e){process.stderr.write(`Perfil de memoria no guardado: ${e.code??'ERROR'}\n`);}
  });
}
