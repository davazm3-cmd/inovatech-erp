// Puerta de evidencia para la corrida mixta de cinco minutos.
const RSS_MAX=512*1024*1024;
const numero=(n)=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const cincoMinutosCubiertos=muestras=>[0,1,2,3,4].every(minuto=>
  muestras.some(m=>numero(m?.offset_ms)&&m.offset_ms>=minuto*60_000&&m.offset_ms<(minuto+1)*60_000));

export function evaluarAceptacionCincoMinutos({sostenida,recursosEsperados,api,recursosDb,recursosDocker,erroresMedicion,protocolo}){
  const fallos=[];
  if(!protocolo?.primeraFria||!protocolo?.escrituras||protocolo?.pausaMs!==60_000||
    protocolo?.intervaloEscrituraMs!==360_000||protocolo?.proyecto!=='inovatech-escala-20261009'||
    protocolo?.puerto!==55465)fallos.push('Protocolo de aceptación de cinco minutos inválido');
  for(const ruta of recursosEsperados){
    const metrica=sostenida?.recursos?.[ruta];
    if(!Number.isInteger(metrica?.n)||metrica.n<1)fallos.push(`Sostenida sin muestras: ${ruta}`);
    else if(!numero(metrica.p95_ms)||metrica.p95_ms>metrica.presupuesto_ms)
      fallos.push(`Sostenida ${ruta}: p95 inválido o sobre presupuesto`);
  }
  if(!Number.isInteger(sostenida?.ciclos_escritura)||sostenida.ciclos_escritura<1||
    !Array.isArray(sostenida.escrituras)||!sostenida.escrituras.some(e=>
      e.captura===201&&e.correccion===200&&e.cancelacion===200&&e.visible===true))
    fallos.push('Sostenida sin escritura exitosa y visible');
  if(!numero(api?.rss_max_bytes)||api.rss_max_bytes===0)fallos.push('RSS API sin medición');
  else if(api.rss_max_bytes>RSS_MAX)fallos.push('RSS API >512 MiB');
  if(!Array.isArray(recursosDb)||!cincoMinutosCubiertos(recursosDb)||recursosDb.some(m=>
    !['conexiones','activas','idle_en_transaccion','esperando_bloqueo'].every(k=>numero(m?.[k]))))
    fallos.push('Sondeos PostgreSQL incompletos');
  if(!Array.isArray(recursosDocker)||!cincoMinutosCubiertos(recursosDocker)||recursosDocker.some(m=>
    !numero(m?.cpu_pct_una_cpu)||typeof m.memoria!=='string'||!m.memoria.trim()||
    !/^[1-9]\d*$/.test(String(m.pids))))fallos.push('Sondeos Docker incompletos');
  if(!Array.isArray(erroresMedicion)||erroresMedicion.length)fallos.push('Errores de medición');
  return fallos;
}
