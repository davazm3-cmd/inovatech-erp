// Historial de Producción por días (LIS-30, sprint 4; David 2026-12-10). El historial de 30 días se arma con dos tramos:
// los días cerrados (del primero a ayer) y hoy. Los días cerrados quedan como base con su instantánea; la siguiente
// lectura los reutiliza si ninguna marca de Historial nueva desde esa instantánea pudo cambiar algo antes de hoy
// (history_change_days.since, 264) y solo recalcula hoy, que es poco. Cualquier otra cosa (marcas no válidas, otra
// instancia, una instantánea que no incluya a la base, un reloj anterior, otro aislamiento, otra huella de catálogo, otro
// día, una marca de antes de hoy) vuelve a los 30 días. Una transacción con escrituras propias lee igual, pero su resultado
// no queda como base. Mismos valores que la lectura de una pieza (leerHistorialCanonico en modulos/produccion.js):
// los conteos son por día; el tiempo por estación se guarda como suma exacta (numeric) y número de muestras por estación y
// se promedia al final con la misma división que avg(); el trabajo en proceso de hoy es el de ayer más las altas menos los
// cierres de hoy, la misma recurrencia de la consulta de una pieza. ERP_HISTORIAL_VERIFICAR=1 compara cada lectura con la
// de una pieza (pruebas; se ignora en producción).
import {HISTORIAL_DISPONIBLE_SQL} from './salud-cache.js';
import {trazaIncremental} from './p7-phase-trace.js';

export const verificarHistorial=()=>process.env.ERP_HISTORIAL_VERIFICAR==='1'&&process.env.APP_ENV!=='produccion';
const BASES_MAXIMAS=4;
const basesPorConfig=new WeakMap();
const cuenta={completas:0,incrementales:0,motivos:{}};
export const estadisticasHistorialPorDias=()=>structuredClone(cuenta);

const ESTADO_SQL=`SELECT current_setting('transaction_isolation') AS aislamiento,pg_current_snapshot()::text AS instantanea,
  pg_postmaster_start_time()::text AS instancia,pg_current_xact_id_if_assigned() IS NOT NULL AS escribio,transaction_timestamp()::text AS ahora`;
const enRepeatableRead=estado=>['repeatable read','serializable'].includes(estado.aislamiento);
const INCLUYE_SQL=`SELECT pg_snapshot_xmax($1::pg_snapshot)>=pg_snapshot_xmax($2::pg_snapshot)
    AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($1::pg_snapshot) x
      WHERE x<pg_snapshot_xmax($2::pg_snapshot) AND pg_visible_in_snapshot(x,$2::pg_snapshot)) AS incluye`;

// $1 laboratorio, $2 zona, $3 primer día, $4 último día: un renglón por día con los conteos del día (misma consulta que la
// de una pieza, acotada a esos días).
const DIAS_SQL=`WITH d AS (SELECT generate_series($3::date,$4::date,'1 day')::date AS day),
      w AS (SELECT $3::date::timestamp AT TIME ZONE $2 AS ini,($4::date+1)::timestamp AT TIME ZONE $2 AS fin),
      ev AS (SELECT (e.at AT TIME ZONE $2)::date AS day,count(*) FILTER (WHERE e.type='entregada') AS delivered,count(*) FILTER (WHERE e.type='creada') AS created,
          count(*) FILTER (WHERE e.type='lista') AS completed
        FROM production_unit_events e,w WHERE e.laboratory_id=$1 AND e.type IN ('entregada','creada','lista') AND e.at>=w.ini AND e.at<w.fin GROUP BY 1),
      rw AS (SELECT (r.created_at AT TIME ZONE $2)::date AS day,count(*) AS n FROM reworks r,w WHERE r.laboratory_id=$1 AND r.created_at>=w.ini AND r.created_at<w.fin GROUP BY 1),
      nc AS (SELECT (x.created_at AT TIME ZONE $2)::date AS day,count(*) AS n FROM nonconformities x,w
        WHERE x.laboratory_id=$1 AND x.created_at>=w.ini AND x.created_at<w.fin GROUP BY 1),
      en AS (SELECT (pu.delivered_at AT TIME ZONE $2)::date AS day,round(avg(extract(epoch FROM pu.delivered_at-pu.created_at)/86400)::numeric,2)::text AS lead_time_days,
          count(*) FILTER (WHERE (pu.delivered_at AT TIME ZONE $2)::date<=CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END) AS on_time
        FROM production_units pu LEFT JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
        LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
        LEFT JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(pu.laboratory_id,pu.work_id),w
        WHERE pu.laboratory_id=$1 AND pu.delivered_at>=w.ini AND pu.delivered_at<w.fin GROUP BY 1)
      SELECT d.day::text AS day,coalesce(ev.delivered,0)::int AS delivered,coalesce(ev.created,0)::int AS created,coalesce(ev.completed,0)::int AS completed,
        coalesce(rw.n,0)::int AS reworks,coalesce(nc.n,0)::int AS nonconformities,en.lead_time_days,coalesce(en.on_time,0)::int AS delivered_on_time
      FROM d LEFT JOIN ev ON ev.day=d.day LEFT JOIN rw ON rw.day=d.day LEFT JOIN nc ON nc.day=d.day LEFT JOIN en ON en.day=d.day ORDER BY d.day`;

// Flujo y tiempo por estación de un tramo. Los días cerrados van de $3 a antes de $4 (hoy); hoy, de $4 en adelante, sin
// límite superior, como la consulta de una pieza.
const flujoSql=tramo=>`SELECT s.code,(e.at AT TIME ZONE $2)::date::text AS day,e.type,count(*)::int AS n FROM production_unit_events e
      JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,coalesce(e.from_station_id,e.to_station_id))
      WHERE e.laboratory_id=$1 AND e.type IN ('entrada','salida','regreso')
        AND e.at>=($3::date::timestamp AT TIME ZONE $2)${tramo==='pasado'?' AND e.at<($4::date::timestamp AT TIME ZONE $2)':''}
      GROUP BY s.code,day,e.type ORDER BY day,s.code,e.type`;
const tiemposSql=tramo=>`SELECT s.code,sum(extract(epoch FROM sal.at-ent.at)/3600)::text AS total,count(*)::text AS n
      FROM production_unit_events sal JOIN LATERAL (SELECT e.at FROM production_unit_events e WHERE e.laboratory_id=sal.laboratory_id AND e.unit_id=sal.unit_id
        AND e.type='entrada' AND e.seq<sal.seq ORDER BY e.seq DESC LIMIT 1) ent ON true
      JOIN stations s ON (s.laboratory_id,s.id)=(sal.laboratory_id,sal.from_station_id)
      WHERE sal.laboratory_id=$1 AND sal.type='salida'
        AND sal.at>=($3::date::timestamp AT TIME ZONE $2)${tramo==='pasado'?' AND sal.at<($4::date::timestamp AT TIME ZONE $2)':''}
      GROUP BY s.code`;
const FLUJO_PASADO=flujoSql('pasado'),FLUJO_HOY=flujoSql('hoy'),TIEMPOS_PASADO=tiemposSql('pasado'),TIEMPOS_HOY=tiemposSql('hoy');
// Promedio final por estación: avg(numeric) es la suma entre el número de muestras (numeric_div); la suma de las sumas
// por tramo es la misma suma exacta.
const TIEMPOS_FINAL=`SELECT x.code,round(sum(x.total)/sum(x.n),2)::text AS avg_hours,sum(x.n)::int AS samples
      FROM unnest($1::text[],$2::numeric[],$3::bigint[]) x(code,total,n) GROUP BY x.code ORDER BY x.code`;
// Trabajo en proceso al cierre de cada día cerrado: la consulta de una pieza ($3 días, $4 hoy) sin el renglón de hoy.
const WIP_PASADO=`WITH b AS (SELECT $4::date AS hoy),
      d AS (SELECT generate_series(b.hoy-($3::int-1),b.hoy-1,'1 day')::date AS day FROM b),
      w AS (SELECT (b.hoy-($3::int-1)+1)::timestamp AT TIME ZONE $2 AS fin0 FROM b),
      u AS (SELECT pu.created_at,least(pu.delivered_at,pu.cancelled_at) AS cierre FROM production_units pu WHERE pu.laboratory_id=$1),
      base AS (SELECT count(*) AS n FROM u,w WHERE u.created_at<w.fin0 AND (u.cierre IS NULL OR u.cierre>=w.fin0)),
      delta AS (SELECT x.day,sum(x.k) AS k FROM (SELECT (u.created_at AT TIME ZONE $2)::date AS day,1 AS k FROM u,w WHERE u.created_at>=w.fin0
          UNION ALL SELECT (u.cierre AT TIME ZONE $2)::date,-1 FROM u,w WHERE u.cierre>=w.fin0) x GROUP BY x.day)
      SELECT d.day::text AS day,(base.n+sum(coalesce(delta.k,0)) OVER (ORDER BY d.day))::int AS wip
      FROM d CROSS JOIN base LEFT JOIN delta ON delta.day=d.day ORDER BY d.day`;
// Cambio de hoy: altas menos cierres de hoy (con al menos dos días, hoy empieza después del cierre del primero).
const WIP_HOY=`WITH w AS (SELECT $3::date::timestamp AT TIME ZONE $2 AS ini,($3::date+1)::timestamp AT TIME ZONE $2 AS fin)
      SELECT ((SELECT count(*) FROM production_units pu,w WHERE pu.laboratory_id=$1 AND pu.created_at>=w.ini AND pu.created_at<w.fin)
        -(SELECT count(*) FROM production_units pu,w WHERE pu.laboratory_id=$1
          AND least(pu.delivered_at,pu.cancelled_at)>=w.ini AND least(pu.delivered_at,pu.cancelled_at)<w.fin))::int AS k`;
const POR_HORA_SQL=`SELECT extract(hour FROM e.at AT TIME ZONE $2)::int AS hour,count(*)::int AS n FROM production_unit_events e
      WHERE e.laboratory_id=$1 AND e.type='entregada' AND e.at>=($3::date::timestamp AT TIME ZONE $2)
        AND e.at<(($3::date+1)::timestamp AT TIME ZONE $2) GROUP BY 1 ORDER BY 1`;

const primerDia=async(c,hoy,dias)=>(await c.query('SELECT ($1::date-($2::int-1))::text AS d',[hoy,dias])).rows[0].d;

async function leerPasado(c,config,{hoy,dias}) {
  const tz=config.laboratoryTimezone,desde=await primerDia(c,hoy,dias);
  const ayer=(await c.query('SELECT ($1::date-1)::text AS d',[hoy])).rows[0].d;
  const days=(await c.query(DIAS_SQL,[config.labId,tz,desde,ayer])).rows;
  const wip=(await c.query(WIP_PASADO,[config.labId,tz,dias,hoy])).rows;
  const porDia=Object.fromEntries(wip.map(r=>[r.day,r.wip]));
  for(const d of days)d.wip_close=porDia[d.day]??0;
  return {days,wipAyer:wip.at(-1)?.wip??0,
    station_flow:(await c.query(FLUJO_PASADO,[config.labId,tz,desde,hoy])).rows,
    tiempos:(await c.query(TIEMPOS_PASADO,[config.labId,tz,desde,hoy])).rows};
}

async function leerHoy(c,config,{hoy}) {
  const tz=config.laboratoryTimezone;
  const [dia]=(await c.query(DIAS_SQL,[config.labId,tz,hoy,hoy])).rows;
  return {dia,k:(await c.query(WIP_HOY,[config.labId,tz,hoy])).rows[0].k,
    station_flow:(await c.query(FLUJO_HOY,[config.labId,tz,hoy])).rows,
    tiempos:(await c.query(TIEMPOS_HOY,[config.labId,tz,hoy])).rows,
    today_hourly:(await c.query(POR_HORA_SQL,[config.labId,tz,hoy])).rows};
}

async function combinar(c,pasado,deHoy) {
  const tiempos=[...pasado.tiempos,...deHoy.tiempos];
  const station_times=(await c.query(TIEMPOS_FINAL,[tiempos.map(t=>t.code),tiempos.map(t=>t.total),tiempos.map(t=>t.n)])).rows;
  const days=[...pasado.days.map(d=>({...d})),{...deHoy.dia,wip_close:pasado.wipAyer+deHoy.k}];
  return {days,station_flow:[...pasado.station_flow.map(r=>({...r})),...deHoy.station_flow],station_times,today_hourly:deHoy.today_hourly};
}

// Devuelve el motivo (texto) por el que hay que leer los días cerrados, o null si la base sigue valiendo.
async function motivoCompleta(c,config,{base,catalogo,estado,hoy}) {
  if(!base)return 'sin_base';
  if(!catalogo)return 'sin_huella';
  if(catalogo!==base.catalogo)return 'catalogo';
  if(!enRepeatableRead(estado))return 'aislamiento';
  if(estado.instancia!==base.instancia)return 'instancia';
  if(!(await c.query(HISTORIAL_DISPONIBLE_SQL)).rows[0].disponible)return 'marcas_no_disponibles';
  const r=(await c.query(`SELECT public.history_change_valid() AS valida,transaction_timestamp()>=$3::timestamptz AS reloj,
    coalesce(has_table_privilege(current_user,to_regclass('public.history_change_days')::oid,'SELECT'),false) AS dias,
    pg_snapshot_xmax($1::pg_snapshot)>=pg_snapshot_xmax($2::pg_snapshot) AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($1::pg_snapshot) x
      WHERE x<pg_snapshot_xmax($2::pg_snapshot) AND pg_visible_in_snapshot(x,$2::pg_snapshot)) AS incluye`,
    [estado.instantanea,base.instantanea,base.ahora])).rows[0];
  if(!r.valida)return 'marcas_no_validas';
  if(!r.dias)return 'marcas_sin_dia';
  if(!r.reloj)return 'reloj_anterior';
  if(!r.incluye)return 'instantanea_anterior';
  // Marcas confirmadas después de la base (visibles ahora, no en la instantánea de la base) con algún instante antes de hoy.
  // Una marca sin detalle de días (anterior a la 264) cuenta como de antes de hoy.
  const {pasado}=(await c.query(`SELECT EXISTS(SELECT 1 FROM public.history_changes h
      WHERE h.laboratory_id=$1 AND h.instance_started=$3::timestamptz AND h.transaction_id>=pg_snapshot_xmin($2::pg_snapshot)
        AND NOT pg_visible_in_snapshot(h.transaction_id,$2::pg_snapshot)
        AND coalesce((SELECT min(x.since) FROM public.history_change_days x WHERE x.laboratory_id=h.laboratory_id
          AND x.instance_started=h.instance_started AND x.transaction_id=h.transaction_id),'-infinity')
          <($4::date::timestamp AT TIME ZONE $5)) AS pasado`,
    [config.labId,base.instantanea,base.instancia,hoy,config.laboratoryTimezone])).rows[0];
  return pasado?'marca_pasada':null;
}

// `hoy`: el día del laboratorio de esta transacción (texto AAAA-MM-DD). `catalogo`: la huella de catálogo de la caché de
// lectura. `completa(c)`: la lectura de una pieza (pruebas y menos de dos días).
export async function historialPorDias(c,config,{dias,hoy,catalogo,completa}) {
  if(dias<2)return completa(c);
  let bases=basesPorConfig.get(config);
  if(!bases){bases=new Map();basesPorConfig.set(config,bases);}
  const clave=JSON.stringify([config.laboratoryTimezone,dias,hoy]);
  const estado=(await c.query(ESTADO_SQL)).rows[0];
  const anterior=bases.get(clave);
  const motivo=await motivoCompleta(c,config,{base:anterior,catalogo,estado,hoy});
  const pasado=motivo?await leerPasado(c,config,{hoy,dias}):anterior.pasado;
  if(motivo){cuenta.completas++;cuenta.motivos[motivo]=(cuenta.motivos[motivo]??0)+1;}else cuenta.incrementales++;
  const resultado=await combinar(c,pasado,await leerHoy(c,config,{hoy}));
  if(verificarHistorial()){
    const una=await completa(c);
    if(JSON.stringify(una)!==JSON.stringify(resultado))throw new Error('Historial por días distinto de la lectura de una pieza');
  }
  trazaIncremental('historial',{modo:motivo?'completa':'incremental',motivo,releidas:motivo?dias:1,filas:resultado.days.length});
  // Base: solo de una lectura REPEATABLE READ con huella de catálogo y sin escrituras propias. Solo avanza; una lectura
  // incremental también la avanza (sus días cerrados son los de la base, comprobados hasta esta instantánea).
  if(enRepeatableRead(estado)&&catalogo&&!estado.escribio){
    if(!anterior&&bases.size>=BASES_MAXIMAS)bases.delete(bases.keys().next().value);
    if(!anterior||anterior.instancia!==estado.instancia||(await c.query(INCLUYE_SQL,[estado.instantanea,anterior.instantanea])).rows[0].incluye){
      bases.delete(clave);
      bases.set(clave,{pasado,catalogo,instantanea:estado.instantanea,instancia:estado.instancia,ahora:estado.ahora});
    }
  }
  return resultado;
}
