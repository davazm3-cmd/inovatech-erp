// Hilo del tablero de Producción (LIS-30, sprint 8; David 2026-12-12, opción A del sprint 7). Guarda las preparaciones
// del tablero y hace aquí, fuera del hilo de la API, todo el trabajo de CPU sobre ellas: armar la preparación con la
// fuente que leyó el hilo principal, construir el modelo del segundo, filtrar y ordenar el corte, el resumen, la versión
// compacta, su serialización y las páginas. No abre conexiones: la caché, sus comprobaciones y todo el SQL siguen en el
// hilo principal, con la instantánea de cada transacción. Usa el mismo núcleo que la lectura en el hilo principal
// (crearNucleoTablero), así que las dos rutas dan lo mismo. Mensajes: tablero-hilo-cliente.js.
import {parentPort,workerData} from 'node:worker_threads';
import {crearNucleoTablero,prepararTablero} from './tablero-produccion.js';
import {congelarLectura} from './salud-cache.js';
import {olvidarVersiones,versionEnMemoria,retenerVersion,soltarVersion,versionesRetenidas,filasDePagina,deserializarVersion,serializarVersion,estadisticasVersiones} from './version-tablero.js';
import {crearTrazaDominioProduccion} from './p7-production-trace.js';

const config=Object.freeze({...workerData.config});
const nucleo=crearNucleoTablero(config);
// Preparaciones por id, la más usada al final. El hilo principal avisa al soltar sus asas (liberar); el tope solo cubre
// avisos tardíos: la caché del tablero guarda 4 generaciones.
const PREPARACIONES_MAX=12;
const preparaciones=new Map();
const desconocida=()=>Object.assign(new Error('Preparación del tablero desconocida en el hilo'),{code:'PREPARACION_DESCONOCIDA'});
function preparacion(id) {
  const p=preparaciones.get(id);
  if(!p)throw desconocida();
  preparaciones.delete(id);preparaciones.set(id,p);
  return p;
}
const comoArrayBuffer=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
async function payloadDe(id) {
  const v=versionEnMemoria(id);
  if(!v)return null;
  // Como guardar() en el hilo principal: si la serialización del precálculo falló (null), se vuelve a intentar.
  const previo=v.payload?await v.payload:null;
  if(previo)return previo;
  v.payload=serializarVersion(v);
  return v.payload;
}
const conTraza=fn=>{const trace=crearTrazaDominioProduccion();try{return fn(trace);}finally{trace?.finish();}};

const tareas={
  preparar({gen,fuente}) {
    preparaciones.set(gen,congelarLectura(prepararTablero(fuente,config)));
    while(preparaciones.size>PREPARACIONES_MAX)preparaciones.delete(preparaciones.keys().next().value);
    return true;
  },
  corte({gen,t,pedido}) {
    const r=conTraza(trace=>nucleo.corte(preparacion(gen),t,pedido,trace));
    if(!r.version)return {summary:r.summary,items:r.items};
    const {id,total,clave}=r.version;
    // Retenida hasta que el hilo principal la suelte (persistirRemotaTrasConfirmar).
    retenerVersion(r.version);
    return {summary:r.summary,version:{id,total,clave,remota:true},posiciones:r.posiciones,reloj:r.reloj,economia:r.economia};
  },
  resumen({gen,t,facetas}) {return conTraza(trace=>nucleo.resumen(preparacion(gen),t,facetas,trace));},
  async precalcular({gen,t}) {return nucleo.precalcular(preparacion(gen),t);},
  async payload({version}) {
    const p=await payloadDe(version);
    return p?{valor:comoArrayBuffer(p),transferir:true}:null;
  },
  pagina({version,posiciones,nowMs,economia}) {
    const v=versionEnMemoria(version);
    return v?filasDePagina(v,posiciones,nowMs,economia):null;
  },
  async cargarYPaginar({version,payload,posiciones,nowMs,economia}) {
    const v=versionEnMemoria(version)??await deserializarVersion(version,Buffer.from(payload.buffer,payload.byteOffset,payload.byteLength));
    return filasDePagina(v,posiciones,nowMs,economia);
  },
  estadisticas() {return {preparaciones:preparaciones.size,retenidas:versionesRetenidas(),versiones:estadisticasVersiones()};},
};
// Avisos sin respuesta.
const avisos={
  liberar({gen}) {preparaciones.delete(gen);},
  soltar({version}) {soltarVersion(version);},
  olvidar() {olvidarVersiones();},
};

// Cada respuesta lleva los contadores de versiones del hilo (pocos números) para que el principal los sume.
const contadoresHilo=()=>{const e=estadisticasVersiones();return {construidas:e.construidas,cargadas:e.cargadas,expulsadas:e.expulsadas,serializar_ms_ultima:e.serializar_ms_ultima};};
function responder(id,valor) {
  const transferible=valor&&typeof valor==='object'&&valor.transferir===true;
  const dato=transferible?valor.valor:valor;
  try { parentPort.postMessage({id,ok:true,valor:dato,contadores:contadoresHilo()},transferible?[dato]:[]); }
  catch(e) {
    // Lo que no admite la copia estructurada (una función colgada de un objeto) viaja como JSON, que es lo mismo que
    // verá quien lo reciba: el corte se guarda en JSON y el resumen se responde en JSON.
    if(e?.name!=='DataCloneError')throw e;
    parentPort.postMessage({id,ok:true,valor:JSON.parse(JSON.stringify(dato)),contadores:contadoresHilo()});
  }
}
parentPort.on('message',async m=>{
  if(avisos[m.tipo]){try{avisos[m.tipo](m);}catch{/* un aviso nunca tumba el hilo */}return;}
  try { responder(m.id,await tareas[m.tipo](m)); }
  catch(e) { parentPort.postMessage({id:m.id,ok:false,error:{message:String(e?.message??e).slice(0,300),code:e?.code??null}}); }
});
