import {openSync,writeFileSync,fsyncSync,closeSync,renameSync,unlinkSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {dirname,basename,join} from 'node:path';

export function guardarCheckpointAtomico(path,value){
  const temporal=join(dirname(path),`.${basename(path)}.${process.pid}.${randomUUID()}.tmp`);
  let fd,dirFd;
  try{
    fd=openSync(temporal,'wx',0o600);
    writeFileSync(fd,JSON.stringify(value));fsyncSync(fd);closeSync(fd);fd=null;
    renameSync(temporal,path);
    dirFd=openSync(dirname(path),'r');fsyncSync(dirFd);closeSync(dirFd);dirFd=null;
  }catch(error){
    if(fd!==undefined&&fd!==null)closeSync(fd);
    if(dirFd!==undefined&&dirFd!==null)closeSync(dirFd);
    try{unlinkSync(temporal);}catch{}
    throw error;
  }
}

const p95=xs=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*.95)-1];
export function resumirHoras({duracionMs,muestras,lecturas,escritores,escrituras,resultadosEscritura=[],
  recursosDb,recursosDocker,apiHorarias,recursos}){
  return Array.from({length:Math.ceil(duracionMs/3_600_000)},(_,index)=>{
    const desde=index*3_600_000,hasta=Math.min(duracionMs,desde+3_600_000);
    const dentro=x=>x.programado_ms>=desde&&x.programado_ms<hasta;
    const tomadas=muestras.filter(dentro),turnos=lecturas.filter(dentro),ciclos=escritores.filter(dentro);
    const resultados=resultadosEscritura.filter(dentro);
    const porRuta=Object.fromEntries(recursos.map(({path,budget})=>{
      const xs=tomadas.filter(x=>x.ruta===path);
      return [path,{n:xs.length,p95_ms:xs.length?p95(xs.map(x=>x.ms)):null,
        max_ms:xs.length?Math.max(...xs.map(x=>x.ms)):null,
        errores:xs.filter(x=>x.status!==200&&x.status!==201).length,presupuesto_ms:budget}];
    }));
    const enHora=x=>x.offset_ms!==null&&x.offset_ms!==undefined&&x.offset_ms>=desde&&x.offset_ms<hasta;
    const db=recursosDb.filter(enHora),docker=recursosDocker.filter(enHora);
    return {hora:index+1,desde_ms:desde,hasta_ms:hasta,
      lecturas:{programadas:turnos.length,iniciadas:turnos.filter(x=>x.tipo==='inicio').length,
        omitidas:turnos.filter(x=>x.tipo==='omitido').length,
        atraso_max_ms:Math.max(0,...turnos.filter(x=>x.tipo==='inicio').map(x=>x.atraso_ms))},
      escritor:{programados:ciclos.length,iniciados:ciclos.filter(x=>x.tipo==='inicio').length,
        omitidos:ciclos.filter(x=>x.tipo==='omitido').length,
        confirmados:escrituras.filter(dentro).length,fallidos:resultados.filter(x=>x.estado==='error').length,
        p95_ms:resultados.length?p95(resultados.map(x=>x.ms)):null},
      rutas:porRuta,
      recursos:{db_conexiones_max:Math.max(0,...db.map(x=>x.conexiones)),
        db_bloqueos_max:Math.max(0,...db.map(x=>x.esperando_bloqueo)),
        postgres_cpu_pct_max:Math.max(0,...docker.map(x=>x.cpu_pct_una_cpu)),
        api_rss_max_bytes:apiHorarias.find(x=>x.hora===index+1)?.rss_ventana_max_bytes??null,
        muestras_db:db.length,muestras_docker:docker.length}};
  });
}
