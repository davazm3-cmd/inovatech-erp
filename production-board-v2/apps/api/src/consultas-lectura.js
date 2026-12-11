import {createHash, randomUUID} from 'node:crypto';
import {canonical} from './contracts.js';
import {ApiError} from './security.js';
import {cursorFor, page, INT, isoText} from './comun.js';

const autorizacion = auth => createHash('sha256').update(canonical({revision: String(auth.auth_revision),
  permisos: [...new Set(auth.grants.map(g => canonical(g)))].sort(), links: [...auth.links].sort(), factor: auth.second_factor})).digest('hex');

const LIMPIEZA_VENCIDOS_MS=30_000,limpiezaVencidos=new Map();
// Hoja de ruta, fila 26: con el proceso servidor, un temporizador borra los cortes vencidos por tandas aunque nadie abra
// listados; entonces el comando ya no los borra (evita que dos transacciones choquen por las mismas filas). Sin él (pruebas
// en proceso) se conserva la limpieza dentro del comando.
// Tanda 1 (David, 2026-11-19): con varias instancias de la API solo una limpia en cada pasada. Como el planificador, cada
// pasada toma un bloqueo consultivo sin esperar; si otra instancia lo tiene, la pasada no hace nada y devuelve null. Es de
// sesión (no de transacción) para que cada tanda siga confirmándose por separado; se suelta al terminar la pasada.
const BLOQUEO_LIMPIEZA="hashtext('consultas.limpieza')";
let limpiezaPeriodica=0;
export function iniciarLimpiezaConsultas(pool,config,{cadaMs=60_000,tanda=1000,maxTandas=20,registrar=()=>{}}={}){
  let activa=null,detenida=false;
  const pasada=async()=>{
    const c=await pool.connect();let fallo;
    try{
      if(!(await c.query(`SELECT pg_try_advisory_lock(${BLOQUEO_LIMPIEZA}) AS ok`)).rows[0].ok)return null;
      try{
        let borradas=0;
        for(let i=0;i<maxTandas&&!detenida;i++){
          const r=await c.query(`DELETE FROM read_queries WHERE laboratory_id=$1 AND id IN (
            SELECT id FROM read_queries WHERE laboratory_id=$1 AND expires_at<=clock_timestamp()-interval '1 minute' ORDER BY expires_at LIMIT $2)`,[config.labId,tanda]);
          borradas+=r.rowCount;if(r.rowCount<tanda)break;
        }
        return borradas;
      }finally{await c.query(`SELECT pg_advisory_unlock(${BLOQUEO_LIMPIEZA})`).catch(e=>{fallo=e;});}
    }catch(e){fallo=e;throw e;}
    // Si no se pudo soltar el bloqueo, la conexión se descarta: al cerrarse, Postgres lo suelta.
    finally{c.release(fallo);}
  };
  const tick=()=>{if(activa||detenida)return;activa=pasada().then(n=>{if(n)registrar({nivel:'info',evento:'consultas_vencidas_borradas',filas:n});},
    e=>registrar({nivel:'aviso',evento:'limpieza_consultas_fallo',codigo:e.code??null})).finally(()=>{activa=null;});};
  const t=setInterval(tick,cadaMs);t.unref();limpiezaPeriodica++;
  return {pasada,async stop(){if(detenida)return;detenida=true;clearInterval(t);limpiezaPeriodica--;await activa;}};
}

// Se llama dentro del comando en REPEATABLE READ; ni los GET ni el navegador escriben estos cortes.
// `version` (P7 sprint 2, solo Producción): {id, posiciones, reloj, economia}. El corte es un descriptor sobre una versión
// compartida por generación: guarda las posiciones de sus filas y el reloj del corte, sin filas propias.
// `bloques` (P7 sprint 4b, Órdenes): {id,total}. El corte referencia los bloques de una versión de lectura compartida.
export async function guardarConsulta(c, config, auth, resource, filters, {items=[],totalItems=items.length,summary,chunkSize=1,encodeChunk=items=>({__items:items}),encodedChunks=null,version=null,bloques=null,trace=null}) {
  if(bloques){
    if(!Number.isSafeInteger(bloques.total)||bloques.total<0)throw new Error('Total interno incompatible');
    totalItems=bloques.total;
  }else if(version){
    if(!Array.isArray(version.posiciones)||!version.posiciones.every(Number.isSafeInteger))throw new Error('Posiciones internas inválidas');
    totalItems=version.posiciones.length;
  }else{
  if(![1,50].includes(chunkSize))throw new Error('Tamaño interno de bloque inválido');
  if(!Number.isSafeInteger(totalItems)||totalItems<0||encodedChunks===null&&totalItems!==items.length)throw new Error('Total interno incompatible');
  if(encodedChunks!==null&&(chunkSize!==50||encodedChunks.length!==Math.ceil(totalItems/50)))throw new Error('Bloques internos incompatibles');
  }
  const id = randomUUID();
  // LIS-30 sprint 6: con la traza de fases (P7_PHASE_TRACE=1) cada sentencia queda medida; un corte de Consumo esperó
  // aquí 10,9 s hasta agotar statement_timeout en Railway (2026-12-10) y la traza no decía en cuál.
  const q=(nombre,sql,params)=>trace ? trace.measure(nombre,()=>c.query(sql,params)) : c.query(sql,params);
  await q('gc_bloqueo','SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', ['read_queries', `${config.labId}:${auth.user_id}:${resource}`]);
  // Limpieza acotada al laboratorio actual, y límite de tres cortes por actor/recurso. La de vencidos del laboratorio corre
  // a lo sumo una vez cada 30 s por proceso (P7, sprint 3): con 20 cortes simultáneos todos borraban las mismas filas y,
  // en REPEATABLE READ, chocaban (40001) y se reintentaban. Un corte vencido no se lee (paginaConsulta lo rechaza).
  // LIS-30 sprint 6: tampoco chocan con el tope por actor. Ese tope solo borra cortes vigentes del actor y las limpiezas
  // de vencidos (esta y la periódica) solo los vencidos hace más de un minuto: como ninguna transacción dura más de 60 s
  // (transaction_timeout, que conexiones.js fija con PostgreSQL 17 o posterior, como en Railway y en local), una fila nunca
  // la borran a la vez dos transacciones. Antes, un corte que borraba los vencidos
  // del laboratorio esperaba a otro actor que borraba su propio corte vencido hasta que este confirmaba, y luego fallaba con
  // 40001 (medido en local con 60 usuarios); si el otro tardaba, la espera llegaba al statement_timeout (Consumo, 10,9 s en
  // Railway el 2026-12-10).
  const ahora=Date.now();
  if(!limpiezaPeriodica&&ahora-(limpiezaVencidos.get(config.labId)??0)>=LIMPIEZA_VENCIDOS_MS){
    limpiezaVencidos.set(config.labId,ahora);
    await q('gc_vencidos',`DELETE FROM read_queries WHERE laboratory_id=$1 AND id IN (
      SELECT id FROM read_queries WHERE laboratory_id=$1 AND expires_at<=clock_timestamp()-interval '1 minute' ORDER BY expires_at LIMIT 100)`, [config.labId]);
  }
  await q('gc_propios',`DELETE FROM read_queries WHERE laboratory_id=$1 AND actor_id=$2 AND resource=$3 AND id IN (
    SELECT id FROM read_queries WHERE laboratory_id=$1 AND actor_id=$2 AND resource=$3 AND expires_at>clock_timestamp()
    ORDER BY created_at DESC,id OFFSET 2)`, [config.labId, auth.user_id, resource]);
  const meta = (await q('gc_insertar',`INSERT INTO read_queries(laboratory_id,id,actor_id,resource,authorization_hash,filters,expires_at,summary,version_id)
    VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '5 minutes',$7,$8)
    RETURNING ${isoText('created_at')} AS corte,${isoText('expires_at')} AS expires_at`,
  [config.labId, id, auth.user_id, resource, autorizacion(auth), filters,
    bloques ? {...summary,total:totalItems,__bloques:{id:bloques.id}}
      : version ? {...summary,total:totalItems,__version:{id:version.id,reloj:version.reloj,economia:Boolean(version.economia),posiciones:version.posiciones}}
      : {...summary,total:totalItems,...(chunkSize>1?{__chunk_size:chunkSize}:{})}, bloques?.id ?? version?.id ?? null])).rows[0];
  if(version||bloques) return {consulta_id: id, ...meta};
  // Bloques privados: menos filas/FK/índices, con posiciones públicas por registro.
  const payload=encodedChunks??(chunkSize===1 ? items : Array.from({length:Math.ceil(items.length/chunkSize)},(_,i)=>encodeChunk(items.slice(i*chunkSize,(i+1)*chunkSize))));
  await q('gc_items',`INSERT INTO read_query_items(laboratory_id,query_id,position,payload)
    SELECT $1,$2,n,p FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS x(p,n)`, [config.labId, id, JSON.stringify(payload)]);
  return {consulta_id: id, ...meta};
}

export async function paginaConsulta(c, config, auth, resource, {consulta_id, cursor, limit},{decodeChunk=payload=>payload.__items,leerVersion=null,leerBloques=null}={}) {
  const query = (await c.query(`SELECT *,${isoText('created_at')} AS corte,${isoText('expires_at')} AS expires_at_text,
    expires_at>clock_timestamp() AS vigente FROM read_queries WHERE laboratory_id=$1 AND id=$2 AND actor_id=$3 AND resource=$4`,
  [config.labId, consulta_id, auth.user_id, resource])).rows[0];
  if (!query) throw new ApiError(404, 'NO_ENCONTRADO');
  if (!query.vigente) throw new ApiError(409, 'CONSULTA_VENCIDA', 'El listado venció; actualiza para volver a la primera página.');
  if (query.authorization_hash !== autorizacion(auth)) throw new ApiError(409, 'AUTORIZACION_CAMBIO', 'Los permisos cambiaron; actualiza el listado.');
  const codec = cursorFor({resource, consulta_id, actor: auth.user_id, laboratory_id: config.labId, filters: query.filters});
  const cur = codec.decode(cursor, [INT]);
  if (cur && (BigInt(cur[0]) < 1n || BigInt(cur[0]) > 9223372036854775807n)) throw new ApiError(400, 'DATOS_INVALIDOS', 'Cursor inválido.');
  const {__chunk_size:chunkSize,__version:version,__bloques:bloques,...summary}=query.summary;
  const after=BigInt(cur?.[0] ?? '0');
  let rows;
  if(version){
    if(!leerVersion)throw new Error('Corte sobre versión sin lector de versión');
    const desde=Number(after),posiciones=version.posiciones.slice(desde,desde+limit+1);
    const filas=await leerVersion(version,posiciones);
    if(!filas)throw new ApiError(409, 'CONSULTA_VENCIDA', 'El listado venció; actualiza para volver a la primera página.');
    rows=filas.map((payload,i)=>({position:String(desde+i+1),payload}));
  }else if(chunkSize===50||bloques){
    const first=after/50n+1n,needed=Math.ceil((Number(after%50n)+limit+1)/50);
    let chunks;
    if(bloques){
      if(!leerBloques)throw new Error('Corte sobre versión de lectura sin lector de bloques');
      chunks=await leerBloques(bloques.id,Number(first),needed);
      if(!chunks)throw new ApiError(409, 'CONSULTA_VENCIDA', 'El listado venció; actualiza para volver a la primera página.');
    }else chunks=(await c.query(`SELECT position::text AS position,payload FROM read_query_items
      WHERE laboratory_id=$1 AND query_id=$2 AND position>=$3::bigint ORDER BY read_query_items.position LIMIT $4`,
    [config.labId,consulta_id,first.toString(),needed])).rows;
    rows=chunks.flatMap(r=>decodeChunk(r.payload).map((payload,i)=>({position:((BigInt(r.position)-1n)*50n+BigInt(i)+1n).toString(),payload})))
      .filter(r=>BigInt(r.position)>after);
  }else rows = (await c.query(`SELECT position::text AS position,payload FROM read_query_items
    WHERE laboratory_id=$1 AND query_id=$2 AND position>$3::bigint ORDER BY read_query_items.position LIMIT $4`,
  [config.labId, consulta_id, cur?.[0] ?? '0', limit + 1])).rows;
  const result = page(rows, limit, codec, r => [r.position]);
  return {...summary, consulta_id, corte: query.corte, expires_at: query.expires_at_text,
    items: result.items.map(r => r.payload), next_cursor: result.next_cursor};
}
