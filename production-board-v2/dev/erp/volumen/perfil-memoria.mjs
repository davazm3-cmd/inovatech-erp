// Observador acotado para el hijo API del arnés. No conserva SQL, parámetros ni filas.
import {performance} from 'node:perf_hooks';

const RECURSOS=new Map([['consultarProduccion','produccion'],['consultarOrdenes','ordenes'],
  ['consultarConsumoUP','consumo-up']]);
const MAX_POR_RECURSO=20,MAX_SEGUNDOS=180;
const memoria=()=>{const m=process.memoryUsage();return {rss:m.rss,heap:m.heapUsed,
  external:m.external,array_buffers:m.arrayBuffers};};

export function crearPerfilMemoria({ahora=()=>performance.now(),leerMemoria=memoria}={}){
  const inicio=ahora(),clientes=new WeakMap(),cortes=[],contadores=Object.fromEntries([...RECURSOS.values()].map(r=>[r,0]));
  const ventanas=[];let activos=0,picoActivos=0,omitidos=0;
  const marca=()=>({ms:Math.round(ahora()-inicio),...leerMemoria()});
  const memoriaInicial=marca();
  function muestrear(){
    const m=marca(),segundo=Math.floor(m.ms/1000);
    if(segundo>=MAX_SEGUNDOS)return;
    const v=ventanas[segundo]??{segundo,rss_max:0,heap_max:0,external_max:0,
      array_buffers_max:0,cortes_activos_max:0};
    v.rss_max=Math.max(v.rss_max,m.rss);v.heap_max=Math.max(v.heap_max,m.heap);
    v.external_max=Math.max(v.external_max,m.external);
    v.array_buffers_max=Math.max(v.array_buffers_max,m.array_buffers);
    v.cortes_activos_max=Math.max(v.cortes_activos_max,activos);
    ventanas[segundo]=v;
  }
  function cerrar(cliente,fase){
    const corte=clientes.get(cliente);if(!corte)return;
    corte[fase]=marca();clientes.delete(cliente);activos--;
  }
  function observar(cliente,sql,valores,promesa){
    if(typeof sql!=='string'||!promesa?.then)return promesa;
    const texto=sql.trimStart();
    if(/^INSERT INTO operations\s*\(/i.test(texto)){
      const recurso=RECURSOS.get(valores?.[3]);
      if(recurso){
        if(contadores[recurso]>=MAX_POR_RECURSO){omitidos++;return promesa;}
        contadores[recurso]++;
        const corte={recurso,reserva:marca(),payload_bytes:null};
        cortes.push(corte);clientes.set(cliente,corte);activos++;
        picoActivos=Math.max(picoActivos,activos);
        promesa.then(()=>{},()=>cerrar(cliente,'error'));
      }
    }else if(/^INSERT INTO read_queries\s*\(/i.test(texto)){
      const corte=clientes.get(cliente);
      if(corte&&valores?.[3]===corte.recurso)corte.antes_guardar=marca();
    }else if(/^INSERT INTO read_query_items\s*\(/i.test(texto)){
      const corte=clientes.get(cliente);
      if(corte&&typeof valores?.[2]==='string'){
        corte.payload_bytes=Buffer.byteLength(valores[2]);
        corte.payload_serializado=marca();
      }
    }else if(/^COMMIT\b/i.test(texto))promesa.then(()=>cerrar(cliente,'confirmado'),()=>cerrar(cliente,'error'));
    else if(/^ROLLBACK\s*;?\s*$/i.test(texto))promesa.then(()=>cerrar(cliente,'error'),()=>cerrar(cliente,'error'));
    return promesa;
  }
  function informe(){
    muestrear();
    return {version:1,alcance:'hijo API; primeros 20 cortes por recurso; ventanas de hasta 180 s',
      reloj:'ms relativos a precarga; memoria compartida por todas las peticiones',
      intervalos_ms:50,limites:{cortes_por_recurso:MAX_POR_RECURSO,segundos:MAX_SEGUNDOS},
      inicio:memoriaInicial,ventanas:ventanas.filter(Boolean),
      cortes,contadores,cortes_omitidos:omitidos,pico_cortes_activos:picoActivos,
      cache_retenida_bytes:null};
  }
  return {observar,muestrear,informe};
}
