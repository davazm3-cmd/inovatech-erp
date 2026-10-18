// Observador acotado para el hijo API del arnés. No conserva SQL, parámetros ni filas.
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';

const RECURSOS=new Map([['consultarProduccion','produccion'],['consultarOrdenes','ordenes'],
  ['consultarConsumoUP','consumo-up']]);
const MAX_POR_RECURSO=20,MAX_SEGUNDOS=180,MAX_HUELLAS_POR_CORTE=40;
const memoria=()=>{const m=process.memoryUsage();return {rss:m.rss,heap:m.heapUsed,
  external:m.external,array_buffers:m.arrayBuffers};};
const redondear=n=>Math.round(n*1000)/1000;

// Etiquetas públicas fijas; el texto SQL y sus parámetros nunca salen del hook.
export function claseSentencia(sql){
  const texto=sql.trimStart();
  if(/^WITH tablas AS\s*\(/i.test(texto))return 'guardia_cache_version';
  if(/^SELECT \(extract\(epoch FROM clock_timestamp\(\)\)\*1000\)::text AS ahora_ms\b/i.test(texto))
    return 'guardia_cache_reloj';
  if(texto.includes('pg_snapshot_xip')||texto.includes('pg_visible_in_snapshot'))return 'guardia_cache_mvcc';
  if(/^WITH elegibles AS MATERIALIZED\b/i.test(texto))return 'fuente_unidades';
  if(/^WITH corte_ordenes AS MATERIALIZED\b/i.test(texto))return 'fuente_ordenes';
  if(/^SELECT pu\.id,pu\.code,pu\.order_id,oa\.folio\b/i.test(texto)&&texto.includes('FROM production_units pu'))
    return 'consumo_unidades';
  if(/^WITH\s+ch AS MATERIALIZED\b/i.test(texto)&&texto.includes('inventory_material_charges'))return 'consumo_cargos';
  if(/^INSERT INTO operations\s*\(/i.test(texto))return 'operacion';
  if(/^INSERT INTO read_queries\s*\(/i.test(texto))return 'guardar_meta';
  if(/^INSERT INTO read_query_items\s*\(/i.test(texto))return 'guardar_items';
  if(/^COMMIT\b/i.test(texto))return 'commit';
  if(/^ROLLBACK\b/i.test(texto))return 'rollback';
  if(/^SET LOCAL plan_cache_mode/i.test(texto))return 'plan_sql';
  return 'otra';
}

export function crearPerfilMemoria({ahora=()=>performance.now(),leerMemoria=memoria}={}){
  const inicio=ahora(),clientes=new WeakMap(),cortes=[],grupos=new WeakMap(),clases=new WeakMap();
  const contadores=Object.fromEntries([...RECURSOS.values()].map(r=>[r,0]));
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
  function registrar(corte,sql,fase,inicioConsulta,promesa){
    const clase=claseSentencia(sql),hash=createHash('sha256').update(sql).digest('hex');
    const porHash=grupos.get(corte),porClase=clases.get(corte);
    const key=`${fase}:${hash}`,classKey=`${fase}:${clase}`;
    promesa.then(()=>terminar(false),()=>terminar(true));
    function terminar(error){
      const ms=Math.max(0,ahora()-inicioConsulta);
      corte.consultas_total++;corte.consultas_ms+=ms;
      if(error)corte.consultas_errores++;
      let claseGrupo=porClase.get(classKey);
      if(!claseGrupo){claseGrupo={fase,clase,n:0,total_ms:0,max_ms:0,errores:0};porClase.set(classKey,claseGrupo);}
      claseGrupo.n++;claseGrupo.total_ms+=ms;claseGrupo.max_ms=Math.max(claseGrupo.max_ms,ms);claseGrupo.errores+=Number(error);
      if(porHash.size>=MAX_HUELLAS_POR_CORTE&&!porHash.has(key)){
        corte.huellas_omitidas++;return;
      }
      let grupo=porHash.get(key);
      if(!grupo){grupo={fase,clase,sha256:hash,n:0,total_ms:0,max_ms:0,errores:0};porHash.set(key,grupo);}
      grupo.n++;grupo.total_ms+=ms;grupo.max_ms=Math.max(grupo.max_ms,ms);grupo.errores+=Number(error);
    }
  }
  function observar(cliente,sql,valores,promesa,inicioConsulta=ahora()){
    if(typeof sql!=='string'||!promesa?.then)return promesa;
    const texto=sql.trimStart();
    let fase;
    if(/^INSERT INTO operations\s*\(/i.test(texto)){
      const recurso=RECURSOS.get(valores?.[3]);
      if(recurso){
        if(contadores[recurso]>=MAX_POR_RECURSO){omitidos++;return promesa;}
        contadores[recurso]++;
        const corte={recurso,reserva:marca(),payload_bytes:null,consultas_total:0,
          consultas_ms:0,consultas_errores:0,huellas_omitidas:0};
        cortes.push(corte);clientes.set(cliente,corte);grupos.set(corte,new Map());clases.set(corte,new Map());activos++;
        picoActivos=Math.max(picoActivos,activos);
        fase='reserva';
        promesa.then(()=>{corte.reserva_confirmada=marca();},()=>cerrar(cliente,'error'));
      }
    }else if(/^INSERT INTO read_queries\s*\(/i.test(texto)){
      const corte=clientes.get(cliente);
      if(corte&&valores?.[3]===corte.recurso)corte.antes_guardar=marca();
      fase='guardar';
    }else if(/^INSERT INTO read_query_items\s*\(/i.test(texto)){
      const corte=clientes.get(cliente);
      if(corte&&typeof valores?.[2]==='string'){
        corte.payload_bytes=Buffer.byteLength(valores[2]);
        corte.payload_serializado=marca();
      }
      fase='persistir';
    }
    const corte=clientes.get(cliente);
    if(corte){
      fase??=corte.payload_serializado?'persistir':corte.antes_guardar?'guardar':'calculo';
      registrar(corte,sql,fase,inicioConsulta,promesa);
    }
    if(/^COMMIT\b/i.test(texto))promesa.then(()=>cerrar(cliente,'confirmado'),()=>cerrar(cliente,'error'));
    else if(/^ROLLBACK\s*;?\s*$/i.test(texto))promesa.then(()=>cerrar(cliente,'error'),()=>cerrar(cliente,'error'));
    return promesa;
  }
  function informe(){
    muestrear();
    return {version:2,alcance:'hijo API; primeros 20 cortes por recurso; ventanas de hasta 180 s',
      reloj:'ms relativos a precarga; memoria compartida por todas las peticiones',
      observacion_sql:'solo durante el corte transaccional; latencia de consulta por cliente (incluye posible cola), sin texto ni parámetros; residual aproximado acotado a cero, incluye JavaScript y espera de caché compartida',
      intervalos_ms:50,limites:{cortes_por_recurso:MAX_POR_RECURSO,segundos:MAX_SEGUNDOS,
        huellas_por_corte:MAX_HUELLAS_POR_CORTE},
      inicio:memoriaInicial,ventanas:ventanas.filter(Boolean),
      cortes:cortes.map(corte=>{
        const porClase=[...clases.get(corte).values()];
        const calculoMs=corte.antes_guardar&&corte.reserva_confirmada
          ? corte.antes_guardar.ms-corte.reserva_confirmada.ms:null;
        const sqlCalculo=porClase.filter(g=>g.fase==='calculo').reduce((n,g)=>n+g.total_ms,0);
        return {...corte,consultas_ms:redondear(corte.consultas_ms),
          tramos:{calculo_ms:calculoMs,calculo_sql_ms:redondear(sqlCalculo),
            calculo_fuera_sql_ms:calculoMs===null?null:redondear(Math.max(0,calculoMs-sqlCalculo)),
            fuente_unidades_sql_ms:redondear(porClase.filter(g=>g.clase==='fuente_unidades').reduce((n,g)=>n+g.total_ms,0)),
            fuente_ordenes_sql_ms:redondear(porClase.filter(g=>g.clase==='fuente_ordenes').reduce((n,g)=>n+g.total_ms,0)),
            consumo_unidades_sql_ms:redondear(porClase.filter(g=>g.clase==='consumo_unidades').reduce((n,g)=>n+g.total_ms,0)),
            consumo_cargos_sql_ms:redondear(porClase.filter(g=>g.clase==='consumo_cargos').reduce((n,g)=>n+g.total_ms,0)),
            guardia_cache_sql_ms:redondear(porClase.filter(g=>g.clase.startsWith('guardia_cache_')).reduce((n,g)=>n+g.total_ms,0))},
          consultas_por_clase:porClase.map(g=>({...g,total_ms:redondear(g.total_ms),max_ms:redondear(g.max_ms)})),
          consultas_por_hash:[...grupos.get(corte).values()].map(g=>({...g,total_ms:redondear(g.total_ms),max_ms:redondear(g.max_ms)}))};
      }),
      contadores,cortes_omitidos:omitidos,pico_cortes_activos:picoActivos,
      cache_retenida_bytes:null};
  }
  return {observar,muestrear,informe};
}
