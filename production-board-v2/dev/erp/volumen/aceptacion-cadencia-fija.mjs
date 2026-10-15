const numero=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;

export function evaluarRecursosCadenciaFija({duracionSegundos,api,recursosDb,recursosDocker,erroresMedicion}){
  const fallos=[];
  if(!Number.isInteger(duracionSegundos)||duracionSegundos<1)return ['Cadencia fija: duración inválida'];
  const minutos=Math.ceil(duracionSegundos/60);
  const cubiertos=items=>Array.isArray(items)&&Array.from({length:minutos},(_,i)=>
    items.some(x=>numero(x?.offset_ms)&&x.offset_ms>=i*60_000&&x.offset_ms<(i+1)*60_000)).every(Boolean);
  if(!numero(api?.rss_max_bytes)||api.rss_max_bytes===0||api.rss_max_bytes>512*1024*1024)
    fallos.push('Cadencia fija: RSS API ausente o >512 MiB');
  if(!cubiertos(recursosDb)||recursosDb.some(x=>
    !['conexiones','activas','idle_en_transaccion','esperando_bloqueo'].every(k=>numero(x?.[k]))))
    fallos.push('Cadencia fija: sondeos PostgreSQL incompletos');
  if(!cubiertos(recursosDocker)||recursosDocker.some(x=>
    !numero(x?.cpu_pct_una_cpu)||typeof x?.memoria!=='string'||!x.memoria.trim()||!/^[1-9]\d*$/.test(String(x.pids))))
    fallos.push('Cadencia fija: sondeos Docker incompletos');
  if(!Array.isArray(erroresMedicion)||erroresMedicion.length)
    fallos.push(`Cadencia fija: ${erroresMedicion?.length??'sin registro'} errores de medición`);
  return fallos;
}
