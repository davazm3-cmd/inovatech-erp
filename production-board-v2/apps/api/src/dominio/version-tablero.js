// Versión compacta del tablero de Producción (P7, opción A, sprint 2).
//
// Una versión es la lista de filas de UP de UNA preparación (generación) para UNA combinación de facetas que alteran
// la fila (comercial y no conformidades: `claveFacetasFila`), en el orden en que el motor las deriva. No copia nada:
// referencia las mismas filas memorizadas que ya usa el modelo (la memo de `construirPreparado`), así que una página
// derivada desde la versión es, por construcción, la fila que el modelo del actor habría producido con el mismo reloj.
//   · tipo 0, UP activa: la memo {unidad, procesoAntesMin, procesoMin, restanteH, startedTs}; la fila se deriva con el
//     reloj del corte mediante `derivarUnidadActiva` (las mismas líneas que aplica `deriveProductionUnits`).
//   · tipo 1, UP entregada: la fila estable (no depende del reloj).
//   · tipo 2, pendiente: la fila estable; `derivarUnidadPendiente` repone flowAgeDays/leadTimeDays con el reloj.
// La faceta economía no parte la memo: sin ella `monto` se anula al servir, como hace `construirPreparado`.
//
// El corte de cada actor (read_queries) guarda solo el descriptor: id de versión, reloj del corte y posiciones de sus
// filas. La versión se persiste UNA vez (production_board_versions, migración 102) para que una página se pueda servir
// tras expulsarla de memoria o tras reiniciar la API; en memoria hay un LRU pequeño por id.
import {promisify} from 'node:util';
import {deflateRaw as deflateRawCb,inflateRaw as inflateRawCb,constants} from 'node:zlib';
import {randomUUID} from 'node:crypto';
import {derivarUnidadActiva,derivarUnidadPendiente} from '../../../../shared/flujo/motor.js';
import {compactarCorteProduccion,expandirCorteProduccion} from './corte-produccion.js';

const deflateRaw=promisify(deflateRawCb),inflateRaw=promisify(inflateRawCb);
export const ACTIVA=0,ESTABLE=1,PENDIENTE=2;
// Tope de versiones en memoria fuera de su preparación. No hay tope de memoria (D-A3, David 2026-11-18): el número se
// conserva por los tiempos de respuesta, no por la memoria.
export const VERSIONES_EN_MEMORIA=2;
const FORMATO=1;

const contadores={construidas:0,persistidas:0,persistencias_fallidas:0,persistencias_omitidas:0,cargadas:0,paginas_memoria:0,paginas_tabla:0,
  expulsadas:0,bytes_ultima:0,serializar_ms_ultima:0};
export const estadisticasVersiones=()=>({...contadores});
export const reiniciarEstadisticasVersiones=()=>{for(const k of Object.keys(contadores))contadores[k]=0;};

const lru=new Map();
function recordar(v){
  lru.delete(v.id);lru.set(v.id,v);
  while(lru.size>VERSIONES_EN_MEMORIA){lru.delete(lru.keys().next().value);contadores.expulsadas++;}
}
// Versiones que se están guardando tras el COMMIT de su corte (sprint 5): siguen en memoria aunque el LRU las expulse,
// porque sus cortes ya respondieron y aún no están en la tabla.
const pendientes=new Map();
// En el hilo del tablero (sprint 8) quien guarda es el hilo principal. Cada corte que recibe una versión la retiene aquí
// (retenerVersion, al construir su respuesta) hasta que el hilo principal la suelta: al revertirse su comando, al quedar
// guardada o al descartarse. Una retención olvidada (un comando que falló entre el corte y su guardado) vence a los
// RETENCION_MAX_MS.
const retenidas=new Map(),RETENCION_MAX_MS=10*60_000;
export function retenerVersion(v) {
  const r=retenidas.get(v.id);
  if(r){r.n++;r.desde=Date.now();}else retenidas.set(v.id,{v,n:1,desde:Date.now()});
  const limite=Date.now()-RETENCION_MAX_MS;
  for(const [id,x] of retenidas)if(x.desde<limite)retenidas.delete(id);
}
export const soltarVersion=id=>{const r=retenidas.get(id);if(r&&--r.n<=0)retenidas.delete(id);};
export const versionesRetenidas=()=>retenidas.size;
export const versionEnMemoria=id=>{const v=lru.get(id);if(v){lru.delete(id);lru.set(id,v);}return v??pendientes.get(id)?.v??retenidas.get(id)?.v??null;};
// Lo que olvida este hilo lo olvida también el del tablero (sprint 8; pruebas y diagnóstico): `alOlvidar` lo registra
// tablero-hilo-cliente.js.
const alOlvidar=new Set();
export const alOlvidarVersiones=f=>{alOlvidar.add(f);return ()=>alOlvidar.delete(f);};
export const olvidarVersiones=()=>{lru.clear();for(const f of alOlvidar)try{f();}catch{/* el aviso nunca falla */}};
// Contadores del hilo del tablero (sprint 8): lo que se construye y carga allá se suma aquí, para que estadisticasVersiones
// siga contando todo el proceso. `cambio`: diferencias desde el último aviso del mismo hilo.
export function sumarEstadisticasHilo(cambio) {
  for(const k of ['construidas','cargadas','expulsadas'])if(Number.isFinite(cambio[k]))contadores[k]+=cambio[k];
  if(Number.isFinite(cambio.serializar_ms_ultima))contadores.serializar_ms_ultima=cambio.serializar_ms_ultima;
}

// `memo`: el WeakMap de filas derivadas de la preparación para esa clave de facetas; `entrada`: la entrada del motor
// (apiUnits y pending, en ese orden, una fila por elemento). Devuelve null si falta alguna fila memorizada.
export function construirVersion({memo,entrada,clave,plazos}) {
  const apiUnits=entrada?.apiUnits??[],pending=entrada?.pending??[];
  const n=apiUnits.length+pending.length,tipos=new Uint8Array(n),valores=new Array(n);
  let i=0;
  for(const u of apiUnits){
    const m=memo.get(u);if(!m)return null;
    if(m.unidad&&Object.hasOwn(m,'restanteH')){tipos[i]=ACTIVA;}else tipos[i]=ESTABLE;
    valores[i++]=m;
  }
  for(const w of pending){const m=memo.get(w);if(!m)return null;tipos[i]=PENDIENTE;valores[i++]=m;}
  contadores.construidas++;
  const v={id:randomUUID(),clave,plazos:plazos??null,tipos,valores,total:n,persistida:false};
  recordar(v);
  return v;
}

// Fila i de la versión con el reloj del corte (ms) y la faceta economía del actor.
export function filaDeVersion(v,i,nowMs,economia) {
  const t=v.tipos[i],x=v.valores[i];
  const fila=t===ACTIVA?derivarUnidadActiva(x,nowMs,v.plazos):t===PENDIENTE?derivarUnidadPendiente(x,nowMs):x;
  return !economia&&fila.monto!=null?{...fila,monto:null}:fila;
}

// Las filas de una página con la forma pública del corte de hoy (orden proyectado a sus siete campos, sin claves
// indefinidas): se reutiliza la misma compactación/expansión que usaban los bloques.
export function filasDePagina(v,posiciones,nowMs,economia) {
  const filas=posiciones.map(p=>filaDeVersion(v,p,nowMs,economia));
  const compacto=compactarCorteProduccion(filas,{},{proyectarOrden:true});
  return expandirCorteProduccion({...compacto.summary,items:compacto.items}).items;
}

export async function serializarVersion(v) {
  const t0=performance.now();
  const filas=new Array(v.total),escalares=new Array(v.total);
  for(let i=0;i<v.total;i++){
    const x=v.valores[i];
    if(v.tipos[i]===ACTIVA){filas[i]=x.unidad;escalares[i]=[x.procesoAntesMin,x.procesoMin,x.restanteH,x.startedTs??null];}
    else{filas[i]=x;escalares[i]=null;}
  }
  const compacto=compactarCorteProduccion(filas,{});
  const json=JSON.stringify({formato:FORMATO,clave:v.clave,plazos:v.plazos,tipos:Array.from(v.tipos),escalares,
    items:compacto.items,dic:compacto.summary});
  const payload=await deflateRaw(Buffer.from(json),{level:constants.Z_BEST_SPEED});
  contadores.bytes_ultima=payload.length;contadores.serializar_ms_ultima=Math.round(performance.now()-t0);
  return payload;
}

export async function deserializarVersion(id,payload) {
  const doc=JSON.parse((await inflateRaw(payload)).toString());
  if(doc.formato!==FORMATO)throw new Error('Formato de versión del tablero desconocido');
  const filas=expandirCorteProduccion({...doc.dic,items:doc.items}).items;
  const tipos=Uint8Array.from(doc.tipos),valores=filas.map((f,i)=>{
    if(tipos[i]!==ACTIVA)return Object.freeze(f);
    const [procesoAntesMin,procesoMin,restanteH,startedTs]=doc.escalares[i];
    return Object.freeze({unidad:Object.freeze(f),procesoAntesMin,procesoMin,restanteH,startedTs});
  });
  const v={id,clave:doc.clave,plazos:doc.plazos,tipos,valores,total:valores.length,persistida:true};
  contadores.cargadas++;recordar(v);
  return v;
}

// Avisos de la transacción del comando: lo que solo vale si confirma (alConfirmar) y lo que deshace una reversión
// (alRevertir). Fuera de un comando (pruebas que llaman directo) lo confirmado corre en el acto.
export function trasConfirmar(c,f){const t=(c.cliente??c).transaccion;if(Array.isArray(t?.alConfirmar))t.alConfirmar.push(f);else f();}
// Lo que deshace una reversión del comando (o del savepoint de su negocio). Fuera de un comando no hay nada que deshacer.
export function trasRevertir(c,f){const t=(c.cliente??c).transaccion;if(Array.isArray(t?.alRevertir))t.alRevertir.push(f);}

// Último uso de cada versión por un corte nuevo. La limpieza no borra una versión con uso reciente; la que deja de tenerlo se
// olvida aquí y puede borrarse, y si un corte la vuelve a usar (la preparación sigue en memoria) se guarda otra vez.
const USO_RECIENTE_MS=6*60_000,usos=new Map();
const usar=id=>{const conocida=usos.has(id);usos.set(id,performance.now());return conocida;};
// Pruebas: como si la versión llevara `ms` sin usarse.
export const envejecerVersion=(id,ms)=>{if(usos.has(id))usos.set(id,usos.get(id)-ms);};
function versionesEnUso(){
  const limite=performance.now()-USO_RECIENTE_MS;
  for(const [id,ms] of usos)if(ms<limite)usos.delete(id);
  return [...usos.keys()];
}

// Espera antes de guardar: la página que el autor pide justo después de su corte no compite con la serialización.
const REINTENTO_MS=1000,PENDIENTES_MAX=4,ESPERA_MS=1000;
let cadena=Promise.resolve();
const registrarFallo=e=>console.error(JSON.stringify({level:'error',where:'version-tablero:guardar',message:String(e?.message??e).slice(0,300)}));
// LIS-30 sprint 5 (David 2026-12-10, opción 1): quien acaba de escribir siempre estrena versión, y guardarla (serializar
// ≈10 850 filas y subir ≈1,9 MB con la copia de 26 000 órdenes) le costaba ≈300 ms antes de responder. Ahora el corte solo
// la marca como «guardándose» y la guarda `pool` DESPUÉS del COMMIT, sin que la respuesta espere; mientras tanto sus páginas
// salen de memoria (`pendientes`). Es la misma garantía que ya tenían los cortes simultáneos de una generación, que la
// referencian sin esperar al COMMIT de quien la guarda (migración 102, sin clave foránea): si el proceso muere antes de
// guardarla, la página responde CONSULTA_VENCIDA y la pantalla pide un corte nuevo. Un cierre ordenado espera a los
// guardados pendientes (`esperarPersistencias`). Supone una sola réplica de la API, como hoy en Railway: otra réplica no
// vería la versión hasta que se guarde.
export function persistirTrasConfirmar(c,pool,config,v) {
  if(!usar(v.id))v.persistida=false;
  if(v.persistida||v.persistiendo)return false;
  v.persistiendo=true;
  trasRevertir(c,()=>{v.persistiendo=false;});
  trasConfirmar(c,()=>{
    // Tope de pendientes: con la base lenta o tomada no se acumulan versiones (≈2 MB cada una) en memoria. La que no cabe
    // no se guarda ahora (se registra); un corte nuevo de esa versión lo vuelve a intentar.
    if(pendientes.size>=PENDIENTES_MAX){v.persistiendo=false;contadores.persistencias_omitidas++;registrarFallo(new Error('guardados pendientes al tope'));return;}
    // En cadena: una versión a la vez (serializar y subir), en el orden de sus cortes.
    const promesa=cadena.then(()=>new Promise(r=>setTimeout(r,ESPERA_MS))).then(()=>guardar(pool,config,v));
    cadena=promesa;
    pendientes.set(v.id,{v,promesa});
  });
  return true;
}
// Un reintento tras un fallo (conexión, tiempo agotado); si vuelve a fallar se registra y la versión sale de `pendientes`:
// sus páginas responden CONSULTA_VENCIDA y la pantalla pide un corte nuevo, que la vuelve a guardar.
async function guardar(pool,config,v) {
  for(let intento=1;;intento++){
    try {
      const payload=(v.payload?await v.payload:null)??await serializarVersion(v);
      await pool.query(`INSERT INTO production_board_versions(laboratory_id,id,generation,rows_total,bytes,payload)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[config.labId,v.id,`${v.clave}:${v.id}`,v.total,payload.length,payload]);
      v.persistida=true;contadores.persistidas++;
      break;
    } catch(e) {
      contadores.persistencias_fallidas++;
      if(intento<2){await new Promise(r=>setTimeout(r,REINTENTO_MS));continue;}
      registrarFallo(e);
      break;
    }
  }
  v.persistiendo=false;pendientes.delete(v.id);
}
export const esperarPersistencias=()=>Promise.all([...pendientes.values()].map(p=>p.promesa));

// Sprint 8: la versión vive en el hilo del tablero (`hilo`, tablero-hilo-cliente.js) y aquí solo su descriptor. Si el hilo
// cae antes de entregar el payload, la versión se pierde como si muriera el proceso: sus cortes responden CONSULTA_VENCIDA
// y la pantalla pide uno nuevo (la misma garantía de arriba, con un modo de fallo más: la caída del hilo).
// Descriptor {id,total,clave,remota:true}. Mismo contrato que persistirTrasConfirmar: tras el COMMIT, en la misma cadena y con el mismo
// tope de pendientes; el hilo la retiene (sus páginas siguen saliendo de memoria) y entrega el payload ya serializado,
// y aquí solo se sube. Las versiones ya guardadas o en curso se recuerdan por id (las últimas GUARDADAS_RECORDADAS).
const remotas=new Map(),GUARDADAS_RECORDADAS=64;
const anotarRemota=(id,estado)=>{remotas.delete(id);remotas.set(id,estado);while(remotas.size>GUARDADAS_RECORDADAS)remotas.delete(remotas.keys().next().value);};
export function persistirRemotaTrasConfirmar(c,pool,config,hilo,v) {
  if(!usar(v.id)&&remotas.get(v.id)==='guardada')remotas.delete(v.id);
  // El corte ya retuvo la versión en el hilo; esta retención se suelta pase lo que pase.
  if(remotas.has(v.id)){hilo.soltar(v.id);return false;}
  anotarRemota(v.id,'guardando');
  trasRevertir(c,()=>{if(remotas.get(v.id)==='guardando')remotas.delete(v.id);hilo.soltar(v.id);});
  trasConfirmar(c,()=>{
    if(pendientes.size>=PENDIENTES_MAX){remotas.delete(v.id);hilo.soltar(v.id);contadores.persistencias_omitidas++;registrarFallo(new Error('guardados pendientes al tope'));return;}
    const promesa=cadena.then(()=>new Promise(r=>setTimeout(r,ESPERA_MS))).then(()=>guardarRemota(pool,config,hilo,v));
    cadena=promesa;
    // Sin `v`: la versión no está en este hilo (versionEnMemoria no la sirve), solo cuenta para el tope y el cierre.
    pendientes.set(v.id,{v:null,promesa});
  });
  return true;
}
async function guardarRemota(pool,config,hilo,v) {
  let guardada=false;
  for(let intento=1;;intento++){
    try {
      const payload=await hilo.payload(v.id);
      if(!payload)throw new Error('La versión ya no está en el hilo del tablero');
      await pool.query(`INSERT INTO production_board_versions(laboratory_id,id,generation,rows_total,bytes,payload)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[config.labId,v.id,`${v.clave}:${v.id}`,v.total,payload.length,payload]);
      guardada=true;contadores.persistidas++;contadores.bytes_ultima=payload.length;
      break;
    } catch(e) {
      contadores.persistencias_fallidas++;
      if(intento<2){await new Promise(r=>setTimeout(r,REINTENTO_MS));continue;}
      registrarFallo(e);
      break;
    }
  }
  if(guardada)anotarRemota(v.id,'guardada');else remotas.delete(v.id);
  pendientes.delete(v.id);
  hilo.soltar(v.id);
}

// Página de una versión que vive en el hilo del tablero: si el hilo ya no la tiene (expulsada o reinicio), se lee de la
// tabla y se le entrega para que la cargue, como cargarVersion en este hilo.
export async function paginaRemota(c,config,hilo,id,posiciones,nowMs,economia) {
  const filas=await hilo.pagina(id,posiciones,nowMs,economia);
  if(filas){contadores.paginas_memoria++;return filas;}
  const row=(await c.query('SELECT payload FROM production_board_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0];
  if(!row)return null;
  contadores.paginas_tabla++;
  try { return await hilo.cargarYPaginar(id,row.payload,posiciones,nowMs,economia); }
  catch(e) {
    if(e?.code!=='PREPARACION_DESCONOCIDA')throw e;
    // El hilo cayó mientras cargaba: se carga en este hilo, como con el hilo apagado.
    return filasDePagina(await deserializarVersion(id,row.payload),posiciones,nowMs,economia);
  }
}

// Versión por id: memoria o tabla (sin reconstruir el modelo).
export async function cargarVersion(c,config,id) {
  const v=versionEnMemoria(id);
  if(v){contadores.paginas_memoria++;return v;}
  const row=(await c.query('SELECT payload FROM production_board_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0];
  if(!row)return null;
  contadores.paginas_tabla++;
  return deserializarVersion(id,row.payload);
}

// Limpieza de versiones viejas FUERA de la transacción del corte (2026-11-23). Dentro de la transacción REPEATABLE READ,
// los cortes simultáneos borraban las mismas filas viejas y todos menos uno terminaban en 40001 y se reintentaban
// completos (lo destapó corte-version en el CI, con versiones de más de seis minutos en la base). Tras el COMMIT, en
// READ COMMITTED, un borrado ajeno ya confirmado se salta sin error, y en este proceso corre una limpieza por tabla a la
// vez. Si falla, la siguiente la repite: no afecta a la respuesta del corte.
const limpiezas=new Set();
export function limpiarTrasConfirmar(c,pool,tabla,sql,params) {
  trasConfirmar(c,()=>{
    if(limpiezas.has(tabla))return;
    limpiezas.add(tabla);
    pool.query(sql,typeof params==='function'?params():params).catch(()=>{/* se repite en el siguiente corte */}).finally(()=>limpiezas.delete(tabla));
  });
}

// Limpieza acotada: versiones del laboratorio con más de seis minutos (un corte dura cinco) que ningún corte vigente
// referencia. La agenda el comando que guarda un corte nuevo y corre después de su COMMIT.
export function limpiarVersiones(c,pool,config,actual) {
  limpiarTrasConfirmar(c,pool,'production_board_versions',`DELETE FROM production_board_versions v WHERE v.laboratory_id=$1 AND v.id<>$2 AND v.id<>ALL($3::uuid[])
    AND v.created_at<clock_timestamp()-interval '6 minutes'
    AND NOT EXISTS (SELECT 1 FROM read_queries q WHERE q.laboratory_id=v.laboratory_id AND q.version_id=v.id
      AND q.expires_at>clock_timestamp())`,()=>[config.labId,actual,versionesEnUso()]);
}
