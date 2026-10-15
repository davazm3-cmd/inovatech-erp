// Resumen por oleada de la fase sostenida: n, p95, máximo y simultáneas por ruta,
// utilización del event loop que solapa cada oleada y lecturas posteriores a cada
// escritura. Sin estado ni reloj propio: recibe muestras ya medidas.
export const p95=xs=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*.95)-1];

// Máximo de intervalos [inicio,fin] abiertos a la vez (barrido por eventos).
export function simultaneasMax(intervalos){
  const eventos=[];
  for(const {inicio_ms,fin_ms} of intervalos){eventos.push([inicio_ms,1]);eventos.push([fin_ms,-1]);}
  eventos.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  let abiertos=0,maximo=0;
  for(const [,delta] of eventos){abiertos+=delta;maximo=Math.max(maximo,abiertos);}
  return maximo;
}

function metricasRuta(xs,presupuesto){
  const ms=xs.map(x=>x.ms);
  return {n:xs.length,p95_ms:xs.length?p95(ms):null,max_ms:xs.length?Math.max(...ms):null,
    simultaneas_max:simultaneasMax(xs),errores:xs.filter(x=>x.status!==200&&x.status!==201).length,
    presupuesto_ms:presupuesto??null};
}

function porRuta(xs,presupuestos){
  const rutas=[...new Set(xs.map(x=>x.ruta))].sort();
  return Object.fromEntries(rutas.map(ruta=>[ruta,metricasRuta(xs.filter(x=>x.ruta===ruta),presupuestos?.[ruta])]));
}

// Media de la utilización del loop en las ventanas que solapan [desde,hasta]
// y máximo del p95 de retraso de esas ventanas. Las ventanas llegan ya
// expresadas en el reloj de las muestras (ms desde el inicio de la fase).
function loopEn(ventanas,desde,hasta){return loopSobre(ventanas,[{inicio_ms:desde,fin_ms:hasta}]);}
// Ventanas que solapan alguna de las lecturas dadas (no la envolvente): en modo
// libre, las lecturas posteriores a una escritura pueden abarcar un valle de reposo.
function loopSobre(ventanas,xs){
  const solapan=ventanas.filter(v=>xs.some(x=>x.fin_ms>v.inicio_ms&&x.inicio_ms<v.fin_ms));
  if(!solapan.length)return {ventanas:0,elu_media:null,retraso_p95_max_ms:null};
  const elus=solapan.map(v=>v.elu?.utilization).filter(x=>typeof x==='number');
  const retrasos=solapan.map(v=>v.p95_ms).filter(x=>typeof x==='number');
  return {ventanas:solapan.length,elu_media:elus.length?elus.reduce((a,b)=>a+b,0)/elus.length:null,
    retraso_p95_max_ms:retrasos.length?Math.max(...retrasos):null};
}

// modo 'cadencia': la oleada k agrupa las muestras programadas en k·intervalo.
// modo 'libre': la oleada k agrupa las muestras iniciadas en [k·intervalo,(k+1)·intervalo).
export function resumirOleadas({muestras,intervaloMs,duracionMs,modo='libre',escrituras=[],ventanasLoop=[],presupuestos={}}){
  if(!Number.isFinite(intervaloMs)||intervaloMs<=0||!Number.isFinite(duracionMs)||duracionMs<=0)throw new Error('Oleadas: intervalo o duración inválidos');
  if(modo!=='cadencia'&&modo!=='libre')throw new Error('Oleadas: modo desconocido');
  const total=Math.ceil(duracionMs/intervaloMs);
  const oleadas=Array.from({length:total},(_,k)=>{
    const xs=modo==='cadencia'?muestras.filter(x=>x.programado_ms===k*intervaloMs)
      :muestras.filter(x=>x.inicio_ms>=k*intervaloMs&&x.inicio_ms<(k+1)*intervaloMs);
    const inicio=xs.length?Math.min(...xs.map(x=>x.inicio_ms)):null,fin=xs.length?Math.max(...xs.map(x=>x.fin_ms)):null;
    return {oleada:k+1,programado_ms:k*intervaloMs,n:xs.length,inicio_ms:inicio,fin_ms:fin,
      loop:xs.length?loopEn(ventanasLoop,inicio,fin):loopEn(ventanasLoop,k*intervaloMs,(k+1)*intervaloMs),
      rutas:porRuta(xs,presupuestos)};
  });
  // Lecturas posteriores a cada escritura. La referencia es el último COMMIT del
  // ciclo (commits_ms), no el fin del ciclo con su lectura de verificación. La
  // oleada posterior es la primera que aún no ha terminado al commit: la distancia
  // lleva signo (negativa y solapa_oleada=true si el commit cayó dentro de ella).
  // En modo libre, las lecturas iniciadas en los 1,25 intervalos siguientes (las
  // oleadas derivan). El loop se promedia sobre el lapso real de esas lecturas.
  const postEscritura=escrituras.map((e,i)=>{
    const commit=e.commits_ms?.length?e.commits_ms[e.commits_ms.length-1]:e.fin_ms;
    const siguiente=oleadas.find(o=>o.fin_ms!==null&&o.fin_ms>=commit);
    const xs=modo==='cadencia'?(siguiente?muestras.filter(x=>x.programado_ms===siguiente.programado_ms):[])
      :muestras.filter(x=>x.inicio_ms>=commit&&x.inicio_ms<commit+intervaloMs*1.25);
    const lapso=xs.length?[Math.min(...xs.map(x=>x.inicio_ms)),Math.max(...xs.map(x=>x.fin_ms))]:null;
    return {escritura:i+1,inicio_ms:e.inicio_ms,fin_ms:e.fin_ms,commits_ms:e.commits_ms??null,commit_ms:commit,
      distancia_a_oleada_ms:siguiente?siguiente.inicio_ms-commit:null,oleada_siguiente:siguiente?.oleada??null,solapa_oleada:siguiente?siguiente.inicio_ms<commit:null,
      n:xs.length,lapso_ms:lapso,loop:lapso?loopSobre(ventanasLoop,xs):{ventanas:0,elu_media:null,retraso_p95_max_ms:null},
      rutas:porRuta(xs,presupuestos)};
  });
  return {modo,intervalo_ms:intervaloMs,oleadas,post_escritura:postEscritura,todas:porRuta(muestras,presupuestos)};
}
