// Versiones de lectura compartidas (P7, opción A, sprint 4b): el corte de Órdenes ya compartido por la caché
// `corte_ordenes` (una entrada por generación, filtros y faceta de economía) se guarda UNA vez con sus bloques de 50 filas
// en read_versions/read_version_items (migración 103); el corte de cada actor guarda solo el descriptor
// (`summary.__bloques` y `read_queries.version_id`). Las filas de Órdenes no dependen del reloj del corte (el día del
// laboratorio forma parte de la clave), así que la versión son exactamente los bloques que antes se copiaban por actor.
// En memoria, un LRU pequeño por id para servir páginas antes de que confirme quien la persiste.
import {randomUUID} from 'node:crypto';
import {trasConfirmar,trasRevertir,limpiarTrasConfirmar} from './version-tablero.js';

const VERSIONES_EN_MEMORIA=4;
const porCorte=new WeakMap(),lru=new Map();
// Último uso de cada versión por un corte nuevo. La limpieza borra versiones viejas que ningún corte vigente referencia, pero un
// corte compartido puede seguir en la caché más tiempo y volver a usarse: mientras tenga uso reciente su versión no se borra, y la
// que ya no lo tiene se retira (el siguiente uso de ese corte estrena id y se vuelve a guardar).
const USO_RECIENTE_MS=6*60_000,usos=new Map();
const contadores={versiones:0,persistidas:0,omitidas_lock:0,bloques_memoria:0,bloques_tabla:0};
export const estadisticasVersionesLectura=()=>({...contadores});
export const reiniciarEstadisticasVersionesLectura=()=>{for(const k of Object.keys(contadores))contadores[k]=0;};
export const olvidarVersionesLectura=()=>lru.clear();
// Pruebas: como si la versión llevara `ms` sin usarse.
export const envejecerVersionLectura=(id,ms)=>{const u=usos.get(id);if(u)u.ms-=ms;};
function versionesEnUso(){
  const limite=performance.now()-USO_RECIENTE_MS;
  for(const [id,{corte,ms}] of usos)if(ms<limite){usos.delete(id);porCorte.delete(corte);}
  return [...usos.keys()];
}
const recordar=v=>{lru.delete(v.id);lru.set(v.id,v);while(lru.size>VERSIONES_EN_MEMORIA)lru.delete(lru.keys().next().value);};

// Versión (id estable) de un corte compartido; `corte.encodedChunks` son sus bloques y `corte.items.length` el total.
export function versionDeCorte(corte,resource) {
  let v=porCorte.get(corte);
  if(!v){v={id:randomUUID(),resource,bloques:corte.encodedChunks,total:corte.items.length,persistida:false};porCorte.set(corte,v);contadores.versiones++;}
  usos.set(v.id,{corte,ms:performance.now()});
  recordar(v);
  return v;
}

// La persiste el primer corte que gana el candado; los demás no esperan ni insertan (sus páginas salen de memoria
// hasta que confirme). Queda marcada como persistida solo tras el COMMIT de ese corte; si se revierte, otro la reintenta.
export async function persistirVersionLectura(c,config,v) {
  // Comprobar y marcar en el mismo tramo síncrono (patrón de la versión del tablero, version-tablero.js).
  if(v.persistida||v.persistiendo)return false;
  v.persistiendo=true;
  const soltar=()=>{v.persistiendo=false;};
  if(Array.isArray((c.cliente??c).transaccion?.alRevertir))trasRevertir(c,soltar);
  let ok;
  try {({ok}=(await c.query('SELECT pg_try_advisory_xact_lock(hashtext($1),hashtext($2)) AS ok',['read_versions',v.id])).rows[0]);}
  catch(e){soltar();throw e;}
  if(!ok){contadores.omitidas_lock++;soltar();return false;}
  if(!(await c.query('SELECT 1 FROM read_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,v.id])).rowCount){
    // ON CONFLICT: si otra transacción la confirmó después de nuestra instantánea, REPEATABLE READ responde 40001 y el
    // comando se reintenta; los bloques solo se insertan con la cabecera propia.
    const nueva=(await c.query('INSERT INTO read_versions(laboratory_id,id,resource,items_total) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',
      [config.labId,v.id,v.resource,v.total])).rowCount>0;
    if(nueva){
      await c.query(`INSERT INTO read_version_items(laboratory_id,version_id,position,payload)
        SELECT $1,$2,n,p FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS x(p,n)`,[config.labId,v.id,JSON.stringify(v.bloques)]);
      contadores.persistidas++;
    }
  }
  trasConfirmar(c,()=>{v.persistida=true;v.persistiendo=false;});
  return true;
}

// Bloques [primero, primero+n) (posiciones desde 1) de una versión: memoria o tabla. Null si la versión ya no existe.
export async function bloquesDeVersion(c,config,id,primero,n) {
  const v=lru.get(id);
  if(v){contadores.bloques_memoria++;recordar(v);return v.bloques.slice(primero-1,primero-1+n).map((payload,i)=>({position:String(primero+i),payload}));}
  const existe=(await c.query('SELECT 1 FROM read_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rowCount>0;
  if(!existe)return null;
  contadores.bloques_tabla++;
  return (await c.query(`SELECT position::text AS position,payload FROM read_version_items
    WHERE laboratory_id=$1 AND version_id=$2 AND position>=$3 ORDER BY position LIMIT $4`,[config.labId,id,primero,n])).rows;
}

export function limpiarVersionesLectura(c,pool,config,actual) {
  // Después del COMMIT del corte, como limpiarVersiones (version-tablero.js): dentro de REPEATABLE READ los cortes
  // simultáneos chocaban al borrar las mismas versiones viejas (40001).
  limpiarTrasConfirmar(c,pool,'read_versions',`DELETE FROM read_versions v WHERE v.laboratory_id=$1 AND v.id<>$2 AND v.id<>ALL($3::uuid[])
    AND v.created_at<clock_timestamp()-interval '6 minutes'
    AND NOT EXISTS (SELECT 1 FROM read_queries q WHERE q.laboratory_id=v.laboratory_id AND q.version_id=v.id
      AND q.expires_at>clock_timestamp())`,()=>[config.labId,actual,versionesEnUso()]);
}
