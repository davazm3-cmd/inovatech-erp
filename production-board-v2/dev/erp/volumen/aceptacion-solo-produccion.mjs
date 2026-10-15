// Evaluador del protocolo «solo Producción» (plan P7 §1): no es la puerta de
// aceptación; comprueba que el informe tiene los datos que las metas necesitan.
// Una ruta con menos de 6 muestras se declara «no medible», no fallida.
const numero=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;

export function evaluarSoloProduccion({duracionSegundos,cadenciaMs,sostenida,oleadas,valles,api,recursosDb,recursosDocker,erroresMedicion,cadencia}){
  const fallos=[];
  if(!Number.isInteger(duracionSegundos)||duracionSegundos<1||!numero(cadenciaMs)||cadenciaMs<=0)return ['Solo Producción: duración o cadencia inválidas'];
  const turnos=Math.ceil(duracionSegundos*1000/cadenciaMs),esperadas=20*turnos;
  for(const ruta of ['/api/v1/produccion/resumen','/api/v1/produccion/tablero/consultas','/api/v1/produccion/tablero']){
    const m=sostenida?.recursos?.[ruta];
    if(!Number.isInteger(m?.n)||m.n<1)fallos.push(`Solo Producción sin muestras: ${ruta}`);
    else if(m.n<6)fallos.push(`Solo Producción no medible (n<6): ${ruta}`);
    else if(m.n<esperadas)fallos.push(`Solo Producción ${ruta}: ${m.n}/${esperadas} muestras`);
    else if(!numero(m.p95_ms))fallos.push(`Solo Producción p95 inválido: ${ruta}`);
  }
  if(cadencia?.turnos_omitidos)fallos.push(`Solo Producción: ${cadencia.turnos_omitidos} turnos omitidos`);
  if(!Array.isArray(oleadas?.oleadas)||oleadas.oleadas.length!==turnos)fallos.push('Solo Producción: resumen de oleadas incompleto');
  else if(oleadas.oleadas.some(o=>o.loop?.ventanas===0))fallos.push('Solo Producción: alguna oleada sin ventanas del event loop (¿--diagnostico-event-loop?)');
  if(!Array.isArray(valles)||valles.length<turnos-1)fallos.push(`Solo Producción: valles ${valles?.length??0}/${turnos-1}`);
  else if(valles.some(v=>v.omitido))fallos.push(`Solo Producción: ${valles.filter(v=>v.omitido).length} valles omitidos`);
  if(!api?.cache||typeof api.cache.tablero!=='object')fallos.push('Solo Producción: sin contadores de caché del tablero');
  if(!Array.isArray(api?.sql_fijas)||!api.sql_fijas.length)fallos.push('Solo Producción: sin lista SQL fija');
  const minutos=Math.ceil(duracionSegundos/60);
  const cubiertos=items=>Array.isArray(items)&&Array.from({length:minutos},(_,i)=>items.some(x=>numero(x?.offset_ms)&&x.offset_ms>=i*60_000&&x.offset_ms<(i+1)*60_000)).every(Boolean);
  if(!cubiertos(recursosDb))fallos.push('Solo Producción: sondeos PostgreSQL incompletos');
  if(!cubiertos(recursosDocker))fallos.push('Solo Producción: sondeos Docker incompletos');
  if(!Array.isArray(erroresMedicion)||erroresMedicion.length)fallos.push(`Solo Producción: ${erroresMedicion?.length??'sin registro'} errores de medición`);
  return fallos;
}
