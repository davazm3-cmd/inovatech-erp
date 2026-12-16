// Cliente del hilo del tablero (LIS-30, sprint 8): vive en el hilo principal y habla con tablero-hilo.js. Uno por
// configuración, compartido por la lectura del tablero, el refrescador y las rutas. Arranca el hilo al primer uso.
//  · La caché del tablero guarda un asa congelada {hilo:true}; este cliente sabe en qué hilo y con qué número vive su
//    preparación y conserva su fuente. Si el hilo ya no la tiene (cayó y arrancó otro, o la expulsó), se la vuelve a mandar
//    una vez y se repite el pedido. Al recolectarse el asa, el hilo suelta esa preparación y aquí se suelta la fuente.
//  · Si el hilo cae a media petición, lo pendiente falla con PREPARACION_DESCONOCIDA. Si cayó con error, no se vuelve a
//    arrancar durante 60 s; después, el siguiente pedido arranca uno nuevo. Mientras tanto (o si preparar falla), el corte
//    y el resumen se calculan en el hilo principal (tablero-produccion.js).
//  · Un pedido sin respuesta en PLAZO_MS cuenta como caída con error: se detiene ese hilo y se sigue como arriba. Sin el
//    plazo, un hilo atorado dejaría esperando para siempre a todas las peticiones del tablero.
//  · El hilo solo retiene el proceso mientras hay pedidos en curso.
import {Worker} from 'node:worker_threads';
import {alOlvidarVersiones,sumarEstadisticasHilo} from './version-tablero.js';

const hilos=new WeakMap();
const registrarError=e=>console.error(JSON.stringify({level:'error',where:'tablero-hilo',message:String(e?.message??e).slice(0,300)}));
// Pruebas: un hilo de imitación para una configuración (fallos que el hilo real no produce a voluntad).
export function usarHiloTablero(config,hilo) {hilos.set(config,hilo);}
export function obtenerHiloTablero(config) {
  let h=hilos.get(config);
  if(!h){h=crearHiloTablero(config);hilos.set(config,h);}
  return h;
}

const error=(message,code)=>Object.assign(new Error(message),{code});
// El mismo tope que una transacción de la API (transaction_timeout, 60 s): después, quien pidió ya no puede usar la respuesta.
const PLAZO_MS=60_000;
export function crearHiloTablero(config,{registrar=registrarError,plazoMs=PLAZO_MS,archivo=new URL('./tablero-hilo.js',import.meta.url)}={}) {
  let worker=null,epoca=0,siguiente=0,generaciones=0,ultimos={},pausaHasta=0;
  // Tras una caída con error, el hilo no se vuelve a arrancar durante PAUSA_MS: mientras tanto se prepara en el hilo
  // principal (un hilo que no arranca no cuesta un intento fallido por petición).
  const PAUSA_MS=60_000;
  const pendientes=new Map();
  // asa → {epoca, gen, fuente}: dónde vive la preparación del asa y con qué rehacerla.
  const asas=new WeakMap();
  const soltadas=new FinalizationRegistry(r=>{if(worker&&r.epoca===epoca)worker.postMessage({tipo:'liberar',gen:r.gen});});
  const ajustarRef=()=>{if(!worker)return;if(pendientes.size)worker.ref();else worker.unref();};
  // El plazo mide cuánto lleva el hilo sin contestar nada, no cuánto espera un pedido en su cola: atiende de uno en uno y una
  // ráfaga de preparaciones lentas no es un hilo muerto. Cada respuesta vuelve a contar el plazo de los que siguen esperando.
  const contarPlazo=(w,tipo)=>setTimeout(()=>{caer(w,new Error(`El hilo del tablero no respondió en ${plazoMs} ms (${tipo})`));w.terminate().catch(()=>{});},plazoMs);
  function caer(w,motivo) {
    if(worker!==w)return;
    worker=null;epoca++;
    for(const p of pendientes.values()){clearTimeout(p.plazo);p.reject(error('El hilo del tablero se detuvo','PREPARACION_DESCONOCIDA'));}
    pendientes.clear();
    if(motivo){registrar(motivo);pausaHasta=Date.now()+PAUSA_MS;}
  }
  function arrancar() {
    epoca++;
    const w=new Worker(archivo,
      {workerData:{config:{labId:config.labId,laboratoryTimezone:config.laboratoryTimezone}}});
    w.on('message',m=>{
      if(m.contadores&&worker===w){
        const cambio={};
        for(const [k,v] of Object.entries(m.contadores))cambio[k]=k==='serializar_ms_ultima'?v:v-(ultimos[k]??0);
        ultimos=m.contadores;sumarEstadisticasHilo(cambio);
      }
      const p=pendientes.get(m.id);if(!p)return;
      clearTimeout(p.plazo);pendientes.delete(m.id);ajustarRef();
      for(const q of pendientes.values()){clearTimeout(q.plazo);q.plazo=contarPlazo(w,q.tipo);}
      if(m.ok)p.resolve(m.valor);else p.reject(error(m.error.message,m.error.code));
    });
    w.on('error',e=>caer(w,e));
    w.on('exit',codigo=>caer(w,codigo===0?null:new Error(`El hilo del tablero terminó con ${codigo}`)));
    worker=w;ultimos={};
  }
  function pedir(tipo,datos,transferir=[]) {
    if(!worker)arrancar();
    const id=++siguiente,w=worker;
    return new Promise((resolve,reject)=>{
      const plazo=contarPlazo(w,tipo);
      pendientes.set(id,{resolve,reject,plazo,tipo});ajustarRef();
      try { worker.postMessage({id,tipo,...datos},transferir); }
      catch(e) { clearTimeout(plazo);pendientes.delete(id);ajustarRef();reject(e); }
    });
  }
  const avisar=(tipo,datos)=>{if(worker)worker.postMessage({tipo,...datos});};
  alOlvidarVersiones(()=>avisar('olvidar',{}));
  async function enviar(r) {
    if(!worker&&Date.now()<pausaHasta)throw error('El hilo del tablero está en pausa tras una caída','PREPARACION_DESCONOCIDA');
    if(!worker)arrancar();
    const gen=++generaciones,e=epoca;
    await pedir('preparar',{gen,fuente:r.fuente});
    if(e!==epoca)throw error('El hilo del tablero se reinició al preparar','PREPARACION_DESCONOCIDA');
    r.epoca=e;r.gen=gen;
  }
  // Una sola reposición a la vez por asa.
  const reponer=r=>r.reponiendo??=enviar(r).finally(()=>{r.reponiendo=null;});
  async function conAsa(asa,fn) {
    const r=asas.get(asa);
    if(!r)throw error('Asa del tablero desconocida','PREPARACION_DESCONOCIDA');
    if(r.epoca!==epoca||!worker)await reponer(r);
    try { return await fn(r.gen); }
    catch(e) {
      if(e?.code!=='PREPARACION_DESCONOCIDA')throw e;
      await reponer(r);
      return fn(r.gen);
    }
  }
  const tiempo=t=>({ahora:t.ahora,instante:t.instante});
  return Object.freeze({
    async preparar(fuente) {
      const r={epoca:null,gen:null,fuente,reponiendo:null};
      await enviar(r);
      const asa=Object.freeze({hilo:true});
      asas.set(asa,r);soltadas.register(asa,r);
      return asa;
    },
    corte(asa,t,pedido) {return conAsa(asa,gen=>pedir('corte',{gen,t:tiempo(t),pedido}));},
    resumen(asa,t,facetas) {return conAsa(asa,gen=>pedir('resumen',{gen,t:tiempo(t),facetas}));},
    precalcular(asa,t) {return conAsa(asa,gen=>pedir('precalcular',{gen,t:tiempo(t)}));},
    async payload(version) {const ab=await pedir('payload',{version});return ab?Buffer.from(ab):null;},
    // Una página que el hilo no puede dar (no tiene la versión o cayó) se lee de la tabla.
    async pagina(version,posiciones,nowMs,economia) {
      return pedir('pagina',{version,posiciones,nowMs,economia}).catch(e=>{if(e?.code==='PREPARACION_DESCONOCIDA')return null;throw e;});
    },
    async cargarYPaginar(version,payload,posiciones,nowMs,economia) {
      return pedir('cargarYPaginar',{version,payload:new Uint8Array(payload),posiciones,nowMs,economia});
    },
    soltar(version) {avisar('soltar',{version});},
    async estadisticas() {return pedir('estadisticas',{});},
    get epoca() {return epoca;},
    async cerrar() {const w=worker;if(!w)return;caer(w,null);await w.terminate();},
  });
}
