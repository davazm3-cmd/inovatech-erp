// Plan de inicios anclado a un reloj monotónico. Cada ejecutor es secuencial:
// un trabajo que cruza el siguiente inicio hace perder ese turno, sin solaparlo.
export async function esperarHasta(deadline,{ahora=()=>performance.now(),
  esperar=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  while(ahora()<deadline)await esperar(deadline-ahora());
}

export async function ejecutarCadenciaFija({inicio,deadline,intervaloMs,atrasoMaxMs=intervaloMs,ejecutar,
  evento=()=>{},ahora=()=>performance.now(),esperar=ms=>new Promise(resolve=>setTimeout(resolve,ms))}) {
  if(!Number.isFinite(inicio)||!Number.isFinite(deadline)||deadline<=inicio
    ||!Number.isFinite(intervaloMs)||intervaloMs<=0||!Number.isFinite(atrasoMaxMs)
    ||atrasoMaxMs<0||atrasoMaxMs>intervaloMs||typeof ejecutar!=='function')throw Error('Cadencia fija inválida');
  const previstos=Math.ceil((deadline-inicio)/intervaloMs);
  let iniciados=0,omitidos=0,finAnterior=null;
  for(let turno=0;turno<previstos;turno++){
    const programado=inicio+turno*intervaloMs;
    await esperarHasta(programado,{ahora,esperar});
    const actual=ahora();
    if(actual>=deadline||finAnterior!==null&&finAnterior>programado
      ||actual-programado>atrasoMaxMs||actual>=programado+intervaloMs){
      omitidos++;evento({tipo:'omitido',turno,programado_ms:programado-inicio,
        atraso_ms:Math.max(0,actual-programado),motivo:actual>=deadline?'fuera_de_jornada':
          finAnterior!==null&&finAnterior>programado?'trabajo_anterior':'atraso_del_reloj'});
      continue;
    }
    iniciados++;evento({tipo:'inicio',turno,programado_ms:programado-inicio,
      atraso_ms:Math.max(0,actual-programado)});
    try{await ejecutar(turno,actual);}finally{finAnterior=ahora();}
  }
  return {previstos,iniciados,omitidos};
}
