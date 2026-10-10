import {equiposLista} from './inteligencia-modulos.js';
import {saludDato} from './inteligencia.js';

// Una instancia por aplicación/base. No se reutiliza por edad ni entre bases.
// El token y los datos se leen en la misma instantánea; las marcas nunca se borran.
// El catálogo entra en la clave para detectar DDL, incluso desactivar/reactivar
// disparadores entre dos lecturas. Si falta cobertura, se calcula sin reutilizar.
// Ordenar h.transaction_id (xid8), no el alias de transaction_id::text: el orden
// textual escogería 9996 por encima de 30039 y perdería el horizonte de datos.
const VERSION_SQL=`WITH tablas AS (
  SELECT c.oid,c.xmin::text AS revision,c.relrowsecurity,c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p','f','m')
    AND c.relname NOT IN ('health_changes','sessions','oidc_attempts','read_queries','read_query_items')
    AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND a.atttypid='uuid'::regtype AND NOT a.attisdropped)),
  cobertura AS (SELECT t.oid,t.revision,t.relrowsecurity,t.relkind,g.xmin::text AS cambio,g.tgenabled,g.tgfoid,h.xmin::text AS truncado,h.tgenabled AS truncate_enabled,h.tgfoid AS truncate_function
    FROM tablas t LEFT JOIN pg_trigger g ON g.tgrelid=t.oid AND g.tgname='health_record_change'
    LEFT JOIN pg_trigger h ON h.tgrelid=t.oid AND h.tgname='health_record_truncate')
 SELECT pg_postmaster_start_time()::text AS instancia,(SELECT oid::text FROM pg_database WHERE datname=current_database()) AS base,
   pg_current_snapshot()::text AS snapshot,
   (SELECT h.transaction_id::text FROM public.health_changes h WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time() ORDER BY h.transaction_id DESC LIMIT 1) AS ultima_transaccion,
   coalesce((SELECT bool_and(coalesce(relkind='r' AND NOT relrowsecurity AND tgenabled='A' AND tgfoid='public.health_record_change()'::regprocedure
     AND truncate_enabled='A' AND truncate_function='public.health_record_change()'::regprocedure,false)) FROM cobertura),false) AS completa,
   (SELECT g.xmin::text FROM pg_trigger g WHERE g.tgrelid='public.health_changes'::regclass AND g.tgname='health_changes_immutable'
     AND g.tgenabled='A' AND g.tgfoid='public.health_changes_immutable()'::regprocedure) AS guarda,
   'public.health_changes'::regclass::oid::text AS registro,
   (SELECT c.relkind='r' AND NOT c.relrowsecurity AND has_table_privilege(c.oid,'SELECT') FROM pg_class c
     WHERE c.oid='public.health_changes'::regclass) AS registro_valido,
   (SELECT md5(string_agg(oid::text||':'||revision||':'||coalesce(cambio,'')||':'||coalesce(truncado,''),',' ORDER BY oid)) FROM cobertura) AS tablas,
   (SELECT md5(string_agg(c.oid::text||':'||c.xmin::text||':'||r.xmin::text,',' ORDER BY c.oid,r.oid)) FROM pg_class c
     JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_rewrite r ON r.ev_class=c.oid WHERE n.nspname='public') AS vistas,
   (SELECT md5(string_agg(p.oid::text||':'||p.xmin::text,',' ORDER BY p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') AS funciones`;

export function crearCacheSalud({calcular=saludDato}={}) {
  const entradas=new Map(),limite=32;
  return async (c,ctx)=>{
    const revision=(await c.query(VERSION_SQL,[ctx.lab])).rows[0];
    if(!revision.completa||!revision.guarda||!revision.registro_valido){entradas.clear();return calcular(c,ctx);}
    const eq=await equiposLista(ctx);
    const equipos=eq.estado==='ok'?{estado:eq.estado,
      operativos:eq.datos.items.filter(x=>x.status!=='retirado').map(x=>Boolean(x.station_id))}:eq;
    // ahora es la hora de esta petición, no una dependencia de los cálculos. El
    // resto incluye fecha, laboratorio, configuración y visibilidad del actor.
    const {leer,ahora,...determinantes}=ctx;
    const {snapshot,ultima_transaccion,...catalogo}=revision;
    const key=JSON.stringify([catalogo,determinantes,equipos]);
    let entrada;
    while((entrada=entradas.get(key))){
      const posterior=await incluyeDatos(c,snapshot,entrada.snapshot,entrada.ultima_transaccion);
      // Un lector antiguo no recibe datos de una instantánea futura ni
      // sustituye la entrada más nueva. Se calcula con su propia vista.
      if(!posterior)return calcular(c,ctx);
      const {cambio}=(await c.query(`SELECT
        EXISTS(SELECT 1 FROM public.health_changes WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
          AND transaction_id>=pg_snapshot_xmax($2::pg_snapshot))
          OR EXISTS(SELECT 1 FROM pg_snapshot_xip($2::pg_snapshot) x JOIN public.health_changes h ON h.transaction_id=x
            WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time()) AS cambio`,[ctx.lab,entrada.snapshot])).rows[0];
      // Otra petición pudo publicar una evaluación mientras esperábamos las
      // comprobaciones SQL. Revalidarla evita que todos los lectores que vieron
      // la entrada vieja creen su propia auditoría después del mismo commit.
      if(entradas.get(key)!==entrada)continue;
      if(cambio){entradas.delete(key);entrada=null;}
      else {entradas.delete(key);entradas.set(key,entrada);}
      break;
    }
    if(!entrada){
      entrada={snapshot,ultima_transaccion};entrada.promise=calcular(c,ctx).catch(e=>{if(entradas.get(key)===entrada)entradas.delete(key);throw e;});
      entradas.set(key,entrada);
      while(entradas.size>limite)entradas.delete(entradas.keys().next().value);
    }
    // Compartir cálculo entre peticiones equivalentes; cada consumidor recibe
    // su copia para que presentación o permisos no modifiquen la de otro actor.
    return structuredClone(await entrada.promise);
  };
}

// Inclusión conservadora de las transacciones completadas. Dos instantáneas
// pueden tener igual xmax y diferente lista de transacciones todavía activas.
export async function incluyeInstantanea(c,actual,anterior) {
  return (await c.query(`SELECT pg_snapshot_xmax($1::pg_snapshot)>=pg_snapshot_xmax($2::pg_snapshot)
    AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($1::pg_snapshot) x
      WHERE x<pg_snapshot_xmax($2::pg_snapshot) AND pg_visible_in_snapshot(x,$2::pg_snapshot)) AS incluye`,[actual,anterior])).rows[0].incluye;
}


// La reutilización requiere incluir los cambios de DATOS de la evaluación,
// no cada transacción ajena (p. ej., refrescar sesiones). Todas las mutaciones
// visibles tienen una marca <= ultimaTransaccion. No recibir datos futuros:
// ninguna puede superar xmax ni estar activa para el lector y visible para el
// productor. Se conserva el criterio anterior si no hay un horizonte probado.
export async function incluyeDatos(c,actual,anterior,ultimaTransaccion) {
  if(ultimaTransaccion===null||ultimaTransaccion===undefined)return incluyeInstantanea(c,actual,anterior);
  return (await c.query(`SELECT $3::xid8<pg_snapshot_xmax($1::pg_snapshot)
    AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($1::pg_snapshot) x
      WHERE x<=$3::xid8 AND pg_visible_in_snapshot(x,$2::pg_snapshot)) AS incluye`,[actual,anterior,ultimaTransaccion])).rows[0].incluye;
}
