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

const contadores={construidas:0,persistidas:0,cargadas:0,omitidas_lock:0,paginas_memoria:0,paginas_tabla:0,expulsadas:0,
  bytes_ultima:0,serializar_ms_ultima:0};
export const estadisticasVersiones=()=>({...contadores});
export const reiniciarEstadisticasVersiones=()=>{for(const k of Object.keys(contadores))contadores[k]=0;};

const lru=new Map();
function recordar(v){
  lru.delete(v.id);lru.set(v.id,v);
  while(lru.size>VERSIONES_EN_MEMORIA){lru.delete(lru.keys().next().value);contadores.expulsadas++;}
}
export const versionEnMemoria=id=>{const v=lru.get(id);if(v){lru.delete(id);lru.set(id,v);}return v??null;};
export const olvidarVersiones=()=>lru.clear();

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

// La persiste el primer POST de corte que la usa y gana el candado de la versión; los demás no esperan ni insertan
// (la sirven desde memoria). Dentro de la transacción del comando; queda marcada como persistida solo tras su COMMIT.
// «Persistida» solo cuando la transacción del corte confirma: si se revierte o se reintenta, otro corte la vuelve a
// intentar. Fuera de un comando (pruebas que llaman directo) se marca en el acto.
export function trasConfirmar(c,f){const t=(c.cliente??c).transaccion;if(Array.isArray(t?.alConfirmar))t.alConfirmar.push(f);else f();}
// Lo que deshace una reversión del comando (o del savepoint de su negocio). Fuera de un comando no hay nada que deshacer.
export function trasRevertir(c,f){const t=(c.cliente??c).transaccion;if(Array.isArray(t?.alRevertir))t.alRevertir.push(f);}

export async function persistirVersion(c,config,v) {
  // Comprobar y marcar en el mismo tramo síncrono: dentro del proceso solo un corte pasa, y queda «guardándose» hasta su
  // COMMIT o su reversión (si otro lo intentara tras ese COMMIT con una instantánea anterior, la inserción chocaría y el
  // comando se reintentaría). El candado de la base cubre a otros procesos.
  if(v.persistida||v.persistiendo)return false;
  v.persistiendo=true;
  const soltar=()=>{v.persistiendo=false;};
  if(Array.isArray((c.cliente??c).transaccion?.alRevertir))trasRevertir(c,soltar);
  let ok;
  try {({ok}=(await c.query('SELECT pg_try_advisory_xact_lock(hashtext($1),hashtext($2)) AS ok',['production_board_versions',v.id])).rows[0]);}
  catch(e){soltar();throw e;}
  if(!ok){contadores.omitidas_lock++;soltar();return false;}
  const existe=(await c.query('SELECT 1 FROM production_board_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,v.id])).rowCount>0;
  if(!existe){
    try {
      const payload=(v.payload?await v.payload:null)??await serializarVersion(v);
      // ON CONFLICT: otra transacción pudo confirmarla después de nuestra instantánea (REPEATABLE READ responde 40001 y el
      // comando se reintenta con una instantánea que ya la ve).
      await c.query(`INSERT INTO production_board_versions(laboratory_id,id,generation,rows_total,bytes,payload)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[config.labId,v.id,`${v.clave}:${v.id}`,v.total,payload.length,payload]);
      contadores.persistidas++;
    } catch(e) {if(!Array.isArray((c.cliente??c).transaccion?.alRevertir))v.persistiendo=false;throw e;}
  }
  trasConfirmar(c,()=>{v.persistida=true;v.persistiendo=false;});
  return true;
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
    pool.query(sql,params).catch(()=>{/* se repite en el siguiente corte */}).finally(()=>limpiezas.delete(tabla));
  });
}

// Limpieza acotada: versiones del laboratorio con más de seis minutos (un corte dura cinco) que ningún corte vigente
// referencia. La agenda el comando que guarda un corte nuevo y corre después de su COMMIT.
export function limpiarVersiones(c,pool,config,actual) {
  limpiarTrasConfirmar(c,pool,'production_board_versions',`DELETE FROM production_board_versions v WHERE v.laboratory_id=$1 AND v.id<>$2
    AND v.created_at<clock_timestamp()-interval '6 minutes'
    AND NOT EXISTS (SELECT 1 FROM read_queries q WHERE q.laboratory_id=v.laboratory_id AND q.version_id=v.id
      AND q.expires_at>clock_timestamp())`,[config.labId,actual]);
}
