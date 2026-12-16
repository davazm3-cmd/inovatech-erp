// Lista de UP de Consumo incremental (LIS-30, sprint de Consumo, opción 1; David 2026-12-08) y, desde el sprint 3 (263),
// sus materiales por trabajo. Mismo método que la lista de UP de Producción (modulos/produccion.js, sprint 1): la última
// lista producida queda como base con su instantánea y la siguiente producción relee solo las UP que marcaron cambios
// desde esa instantánea (unit_changes: UP, orden o trabajo), quita las que salieron de la ventana por tiempo y conserva el
// resto. Todo lo que lee `unidadesConsumoSql` deja marca en unit_changes: production_units, order_admin, works,
// work_versions, catálogo y estaciones (global), reworks, stock_reservations, inventory_delivery_custody,
// health_material_facts, las líneas de demanda vigente, consumos, inutilizaciones, diferencias, correcciones de captura
// (global) y business_events (demanda pendiente). Los materiales leen además stock_movements (por trabajo), skus y
// stock_lots (global), marcados desde la 263; las entradas de la bitácora de custodia mueven su custodia en la misma
// transacción y los costos congelados se insertan con su movimiento. Los materiales de un trabajo se releen si tiene
// marcas (o alguna de sus UP se releyó) y se reutilizan si no, siempre que el método de costeo sea el de la base.
// Cualquier marca global, otra instancia de PostgreSQL, marcas no válidas, una instantánea que no incluya a la base, un
// reloj anterior, un aislamiento distinto de REPEATABLE READ, otra huella de catálogo o un cambio en la validez de la
// proyección D20 vuelven a la lectura completa. Una transacción con escrituras propias (el corte de quien acaba de
// escribir corre dentro de su comando) sí lee incremental: sus escrituras en tablas marcadas dejan marca con su propio
// xid, que su instantánea ve; pero su resultado no queda como base, porque esas escrituras podrían deshacerse.
// ERP_CONSUMO_VERIFICAR=1 compara cada producción con la lectura completa (pruebas).
import {UNIDADES_DISPONIBLE_SQL} from './salud-cache.js';
import {unidadesConsumoSql} from './consumo-unidades.js';
import {inicioVentanaSql} from './unidades-elegibles.js';
import {trazaIncremental} from './p7-phase-trace.js';

const DELTA_MAXIMO=2000,BASES_MAXIMAS=4;
// Solo pruebas: en producción la verificación se ignora (cada producción leería dos veces y una diferencia daría 503).
export const verificarConsumo=()=>process.env.ERP_CONSUMO_VERIFICAR==='1'&&process.env.APP_ENV!=='produccion';
const basesPorConfig=new WeakMap();
const cuenta={completas:0,incrementales:0,filas_releidas:0,motivos:{},materiales:{completos:0,incrementales:0,trabajos_releidos:0}};
export const estadisticasConsumoIncremental=()=>structuredClone(cuenta);
const SQL_COMPLETA=new Map(),SQL_DELTA=new Map();
const sqlDe=(mapa,proyeccionD20,porIds)=>{
  if(!mapa.has(proyeccionD20))mapa.set(proyeccionD20,unidadesConsumoSql({proyeccionD20,porIds,numero:true}));
  return mapa.get(proyeccionD20);
};
const ESTADO_SQL=`SELECT current_setting('transaction_isolation') AS aislamiento,pg_current_snapshot()::text AS instantanea,
  pg_postmaster_start_time()::text AS instancia,pg_current_xact_id_if_assigned() IS NOT NULL AS escribio,transaction_timestamp()::text AS ahora`;
const enRepeatableRead=estado=>['repeatable read','serializable'].includes(estado.aislamiento);

async function incluyeInstantanea(c,actual,anterior) {
  return (await c.query(`SELECT pg_snapshot_xmax($1::pg_snapshot)>=pg_snapshot_xmax($2::pg_snapshot)
    AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($1::pg_snapshot) x
      WHERE x<pg_snapshot_xmax($2::pg_snapshot) AND pg_visible_in_snapshot(x,$2::pg_snapshot)) AS incluye`,[actual,anterior])).rows[0].incluye;
}

const guardarFilas=(rows,filas,numeros)=>{
  for(const row of rows){numeros.set(row.id,row.__unit_number);delete row.__unit_number;filas.set(row.id,row);}
};

// Devuelve {filas,numeros,releidas} o el motivo (texto) por el que hay que leer completo.
async function leerDelta(c,config,parametros,proyeccionD20,base,catalogo,estado,medir) {
  if(!base)return 'sin_base';
  // DDL, disparadores o base distinta (la huella del catálogo de la caché): las marcas no cubren esos cambios.
  if(!catalogo)return 'sin_huella';
  if(catalogo!==base.catalogo)return 'catalogo';
  if(!enRepeatableRead(estado))return 'aislamiento';
  if(estado.instancia!==base.instancia)return 'instancia';
  // La validez de la proyección de materiales (D20) decide la variante de la consulta.
  if(proyeccionD20!==base.proyeccionD20)return 'proyeccion_materiales';
  if(!(await c.query(UNIDADES_DISPONIBLE_SQL)).rows[0].disponible)return 'marcas_no_disponibles';
  const delta=(await c.query(`SELECT public.unit_change_valid() AS valida,transaction_timestamp()>=$5::timestamptz AS reloj,
    pg_snapshot_xmax($2::pg_snapshot)>=pg_snapshot_xmax($3::pg_snapshot) AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($2::pg_snapshot) x
      WHERE x<pg_snapshot_xmax($3::pg_snapshot) AND pg_visible_in_snapshot(x,$3::pg_snapshot)) AS incluye,
    coalesce((SELECT json_agg(DISTINCT jsonb_build_array(h.scope_kind,h.scope_id)) FROM public.unit_changes h
      WHERE h.laboratory_id=$1 AND h.instance_started=$4::timestamptz AND h.transaction_id>=pg_snapshot_xmin($3::pg_snapshot)
        AND NOT pg_visible_in_snapshot(h.transaction_id,$3::pg_snapshot)),'[]') AS marcas`,
    [config.labId,estado.instantanea,base.instantanea,base.instancia,base.ahora])).rows[0];
  if(!delta.valida)return 'marcas_no_validas';
  // Con un reloj anterior al de la base la ventana sería más amplia que la suya.
  if(!delta.reloj)return 'reloj_anterior';
  if(!delta.incluye)return 'instantanea_anterior';
  const porTipo={global:[],order:[],work:[],unit:[]};
  for(const [tipo,id] of delta.marcas)porTipo[tipo].push(id);
  if(porTipo.global.length)return 'marca_global';
  // Salen por tiempo las UP terminadas cuya entrega o cancelación cruzó la frontera de la ventana desde la base.
  const [lab,estadoFiltro,dias,,zona]=parametros;
  const {ids,salen}=(await c.query(`SELECT
    coalesce((SELECT array_agg(DISTINCT pu.id) FROM production_units pu WHERE pu.laboratory_id=$1
      AND (pu.id=ANY($2::uuid[]) OR pu.order_id=ANY($3::uuid[]) OR pu.work_id=ANY($4::uuid[]))),'{}') AS ids,
    CASE WHEN $7='todas' THEN '{}'::uuid[] ELSE coalesce((SELECT array_agg(pu.id) FROM production_units pu WHERE pu.laboratory_id=$1
      AND pu.status NOT IN ('en_flujo','lista')
      AND coalesce(pu.delivered_at,pu.cancelled_at)>=${inicioVentanaSql('$6','$8','$5::timestamptz')}
      AND coalesce(pu.delivered_at,pu.cancelled_at)<${inicioVentanaSql('$6','$8')}),'{}') END AS salen`,
    [lab,porTipo.unit,porTipo.order,porTipo.work,base.ahora,dias,estadoFiltro,zona])).rows[0];
  const releer=[...new Set([...ids,...porTipo.unit])];
  if(releer.length>DELTA_MAXIMO)return 'delta_grande';
  const filas=new Map(base.filas),numeros=new Map(base.numeros);
  for(const id of [...releer,...salen]){filas.delete(id);numeros.delete(id);}
  if(releer.length)guardarFilas((await medir('unidades_sql',sqlDe(SQL_DELTA,proyeccionD20,true),[...parametros,releer])).rows,filas,numeros);
  // Trabajos cuyos materiales hay que releer: los marcados por trabajo (reservas, custodias, consumos, movimientos) y los de
  // las UP releídas (una marca de UP u orden no cambia materiales, pero releerlos es barato y no hace falta distinguir).
  const trabajos=new Set(porTipo.work);
  for(const id of releer){const f=filas.get(id);if(f)trabajos.add(f.work_id);}
  return {filas,numeros,releidas:releer.length,trabajos};
}

// `parametros`: [$1 laboratorio, $2 'activas'|'todas', $3 días, $4 patrón ILIKE o null, $5 zona], los de `unidadesConsumoSql`.
// `catalogo`: la huella de catálogo que la caché de lectura pasa al productor. `medir(nombre,sql,params)` hace la consulta.
// `materiales` (opcional): {metodo, leer(workIds)→Map(work_id→entrada)}. Los materiales de cada trabajo quedan en la misma base
// que la lista (misma instantánea) y se reutilizan si el trabajo no tiene marcas desde ella y el método de costeo es el mismo.
// Devuelve {rows, materiales} (materiales: Map de los trabajos de la lista, o null sin la opción).
export async function unidadesConsumoIncrementales(c,config,{parametros,proyeccionD20,catalogo,medir,materiales=null}) {
  let bases=basesPorConfig.get(config);
  if(!bases){bases=new Map();basesPorConfig.set(config,bases);}
  const clave=JSON.stringify(parametros.slice(1));
  const estado=(await c.query(ESTADO_SQL)).rows[0];
  const anterior=bases.get(clave);
  let base=await leerDelta(c,config,parametros,proyeccionD20,anterior,catalogo,estado,medir);
  if(typeof base==='string'){
    const motivo=base;
    cuenta.completas++;cuenta.motivos[motivo]=(cuenta.motivos[motivo]??0)+1;
    const filas=new Map(),numeros=new Map();
    guardarFilas((await medir('unidades_sql',sqlDe(SQL_COMPLETA,proyeccionD20,false),parametros)).rows,filas,numeros);
    base={filas,numeros,releidas:filas.size,motivo};
  } else {cuenta.incrementales++;cuenta.filas_releidas+=base.releidas;}
  const rows=[...base.filas.values()].sort((a,b)=>base.numeros.get(a.id)-base.numeros.get(b.id));
  if(verificarConsumo()){
    const completa=(await c.query(unidadesConsumoSql({proyeccionD20}),parametros)).rows;
    const a=JSON.stringify(completa),b=JSON.stringify(rows);
    if(a!==b)throw new Error(`Lista incremental de UP de Consumo distinta de la completa (${rows.length} contra ${completa.length} filas)`);
  }
  trazaIncremental('consumo',{modo:base.motivo?'completa':'incremental',motivo:base.motivo??null,releidas:base.releidas,filas:rows.length});
  let porTrabajo=null;
  if(materiales){
    const trabajos=[...new Set(rows.map(r=>r.work_id))];
    const previos=!base.motivo&&anterior?.materiales?.metodo===materiales.metodo?anterior.materiales.porTrabajo:null;
    porTrabajo=new Map();
    const releer=[];
    for(const w of trabajos){
      if(previos?.has(w)&&!base.trabajos.has(w))porTrabajo.set(w,previos.get(w));else releer.push(w);
    }
    if(releer.length){for(const [w,e] of await materiales.leer(releer))porTrabajo.set(w,e);}
    if(previos){cuenta.materiales.incrementales++;}else cuenta.materiales.completos++;
    cuenta.materiales.trabajos_releidos+=releer.length;
    trazaIncremental('consumo_materiales',{modo:previos?'incremental':'completa',motivo:previos?null:(base.motivo??(anterior?.materiales?'metodo':'sin_base')),releidas:releer.length,filas:trabajos.length});
  }
  // Sirve de base solo una lectura en REPEATABLE READ (fuera de él la instantánea cambia por sentencia), con huella de
  // catálogo y de una transacción sin escrituras propias (que podrían deshacerse sin dejar marca). La base solo avanza.
  if(enRepeatableRead(estado)&&catalogo&&!estado.escribio){
    if(!anterior&&bases.size>=BASES_MAXIMAS)bases.delete(bases.keys().next().value);
    if(!anterior||anterior.instancia!==estado.instancia||(await incluyeInstantanea(c,estado.instantanea,anterior.instantanea))){
      bases.delete(clave);
      bases.set(clave,{filas:base.filas,numeros:base.numeros,proyeccionD20,catalogo,instantanea:estado.instantanea,
        instancia:estado.instancia,ahora:estado.ahora,materiales:porTrabajo?{metodo:materiales.metodo,porTrabajo}:null});
    }
  }
  return {rows,materiales:porTrabajo};
}
