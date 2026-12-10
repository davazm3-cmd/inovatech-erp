import {historialPorDias} from '../dominio/historial-por-dias.js';
import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid, motivoCaptura} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, shortText, optionalText, fail, audit, currentSettings, labToday, isoText, atText,
  cursorFor, page, cursorParam, limitParam, AT, ID} from '../comun.js';
import {unidadParaActualizar, avanzarUnidad, adelantarUnidad, regresarUnidad, iniciarUnidad, bloquearEnviosDe, ponerEnEspera, liberarEspera} from '../dominio/flujo.js';
import {ambito} from '../ajustes/index.js';
import {estadoMaterialesSql} from '../dominio/inventarios.js';
import {crearCacheLectura,congelarLectura,UNIDADES_DISPONIBLE_SQL} from '../dominio/salud-cache.js';
import {filtroUnidadesSql} from '../dominio/unidades-elegibles.js';
import {trazaIncremental} from '../dominio/p7-phase-trace.js';
import {leerTiempos, aplicarTiempos} from '../dominio/tiempos.js';

// Producción · Torre de Control. Las métricas del tablero (espera, capacidad consumida, riesgo, restricción) se
// calculan con HECHOS persistidos (eventos de la UP) y con estándares de configuración versionada; nada se simula.
const LEER = ['produccion.leer', 'ordenes.leer'];
const OPERAR = ['produccion.operar'];
const idParam = z.strictObject({id: uuid});
const ECONOMIA = ['ordenes.economia', 'finanzas.leer'];

// Medición del flujo de cada UP con sus eventos (base de la Eficiencia de Flujo MEDIDA; docs/ERP-ESTIMACIONES.md §2).
// Visita = paso por un nodo que termina en «salida» (completar o adelantar), la misma definición que Inteligencia
// (VISITAS_SQL) y Salud del dato («salidas con inicio registrado»). Tiene inicio si entre su entrada previa y su salida
// alguien registró «Iniciar en estación». Por UP: visitas, visitas con inicio, segundos de proceso = Σ (salida − inicio)
// de las visitas con inicio, y segundos de ciclo = entrega − incorporación (solo entregadas). Los pasos que terminan en
// regreso o en la entrega no son visitas: su tiempo cuenta en el ciclo y no en el proceso. Texto decimal de numeric.
export const MEDICION_FLUJO_SQL = `(SELECT json_build_object('visits',count(*)::int,'visits_started',count(v.inicio_at)::int,
    'process_seconds',coalesce(sum(extract(epoch FROM v.at-v.inicio_at)),0)::text,
    'cycle_seconds',CASE WHEN pu.delivered_at IS NOT NULL THEN extract(epoch FROM pu.delivered_at-pu.created_at)::text END)
  FROM (SELECT s.at,(SELECT i.at FROM production_unit_events i WHERE i.laboratory_id=s.laboratory_id AND i.unit_id=s.unit_id AND i.type='inicio'
      AND i.seq<s.seq AND i.seq>coalesce((SELECT max(e.seq) FROM production_unit_events e WHERE e.laboratory_id=s.laboratory_id AND e.unit_id=s.unit_id
        AND e.type='entrada' AND e.seq<s.seq),0) ORDER BY i.seq DESC LIMIT 1) AS inicio_at
    FROM production_unit_events s WHERE s.laboratory_id=pu.laboratory_id AND s.unit_id=pu.id AND s.type='salida' OFFSET 0) v)`;

const INSPECCION_SQL=`(SELECT json_build_object('attempt',qi.attempt,'outcome',qi.outcome,'at',${isoText('qi.at')}) FROM quality_inspections qi
    WHERE qi.laboratory_id=pu.laboratory_id AND qi.unit_id=pu.id ORDER BY qi.attempt DESC LIMIT 1)`;
const EVIDENCIAS_SQL=`(SELECT count(*) FROM attachments a WHERE a.laboratory_id=pu.laboratory_id AND a.entity='unidad' AND a.entity_id=pu.id AND a.withdrawn_at IS NULL)::int`;
const EVENTO_SQL=`(SELECT json_build_object('type',e.type,'at',${isoText('e.at')},'actor',eu.display_name,'station',coalesce(ets.code,efs.code),'cause',e.cause)
    FROM production_unit_events e JOIN users eu ON (eu.laboratory_id,eu.id)=(e.laboratory_id,e.actor_id)
    LEFT JOIN stations ets ON (ets.laboratory_id,ets.id)=(e.laboratory_id,e.to_station_id) LEFT JOIN stations efs ON (efs.laboratory_id,efs.id)=(e.laboratory_id,e.from_station_id)
    WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id ORDER BY e.seq DESC LIMIT 1)`;
const TECNICO_SQL=`(SELECT sm.display_name FROM production_unit_events e JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(e.laboratory_id,e.technician_staff_id)
    WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id AND e.technician_staff_id IS NOT NULL ORDER BY e.seq DESC LIMIT 1)`;
const UNIDADES_SQL = `SELECT pu.id AS unit_id,pu.code,pu.order_id,oa.folio,h.patient_reference,d.display_name AS dentist_name,d.id AS dentist_id,
  cu.id AS customer_id,cu.display_name AS customer_name,cu.kind AS customer_kind,
  oa.priority AS priority,
  si.code AS site_code,
  pu.work_id,wv.catalog_item_id,cv.display_name AS work_name,ci.category,wv.quantity::text AS quantity,wv.unit,
  wv.work_revision::text AS effective_work_revision,w.work_revision::text AS latest_work_revision,
  pl.code AS line_code,pr.code AS route_code,pu.route_version,pu.node_ordinal,n.node_code,n.label AS node_label,n.node_type,n.estimated_minutes,
  (SELECT count(*) FROM route_nodes x WHERE x.laboratory_id=pu.laboratory_id AND x.route_id=pu.route_id AND x.version=pu.route_version)::int AS nodes_total,
  s.code AS station_code,s.label AS station_label,s.kind AS station_kind,${isoText('pu.entered_at')} AS entered_at,${isoText('pu.started_at')} AS started_at,
  ${isoText('pu.created_at')} AS created_at,${isoText('o.submitted_at')} AS submitted_at,
  CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END::text AS committed_due_date,
  pu.status,pu.quality_status,${isoText('pu.delivered_at')} AS delivered_at,pu.revision::text AS revision,
  ${isoText('pu.on_hold_at')} AS on_hold_at,pu.hold_reason,
  (pu.delivered_at AT TIME ZONE $3)::date::text AS delivered_day,${MEDICION_FLUJO_SQL} AS flow_measure,
  (SELECT count(*) FROM production_unit_events e WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id AND e.type='regreso')::int AS returns_count,
  (SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id)::int AS reworks_total,
  (SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id AND r.status<>'completado')::int AS reworks_open,
  (SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=pu.laboratory_id AND x.unit_id=pu.id)::int AS ncs_total,
  (SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=pu.laboratory_id AND x.unit_id=pu.id AND x.status<>'cerrada')::int AS ncs_open,
  ${INSPECCION_SQL} AS last_inspection,
  -- AUD-131: una UP entregada o cancelada no calcula su estado de materiales en la lista (null, «no aplica»).
  CASE WHEN pu.status IN ('entregada','cancelada') THEN NULL ELSE ${estadoMaterialesSql('pu', 'sr.work_id=pu.work_id')} END AS materials_status,
  ${EVIDENCIAS_SQL} AS evidence_count,${EVENTO_SQL} AS last_event,${TECNICO_SQL} AS last_technician,
  qw.total::text AS amount_share
 FROM production_units pu
 JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
 JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
 JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
 JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
 LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
 LEFT JOIN sites si ON (si.laboratory_id,si.id)=(oa.laboratory_id,oa.site_id)
 JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
 JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=
   (w.laboratory_id,w.id,public.capture_work_revision_at_node(pu.laboratory_id,pu.work_id,pu.node_ordinal))
 LEFT JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)
 JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
 JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
 JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
 JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(pu.laboratory_id,pu.route_id)
 JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(pu.laboratory_id,pu.route_id,pu.route_version,pu.node_ordinal)
 JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
 LEFT JOIN order_quote_works qw ON (qw.laboratory_id,qw.order_id,qw.work_id,qw.quote_revision)=
   (pu.laboratory_id,pu.order_id,pu.work_id,coalesce(oa.frozen_quote_revision,oa.current_quote_revision))`;

const unitReceipt = receiptFrom({operation_id: z.string(), unit_id: z.string(), unit_code: z.string(), station: z.string(), status: z.string(), revision: z.string(),
  rework_code: z.string().nullable()});
// AUD-104: el regreso dice además de qué envío abierto (y bulto) salió la unidad.
const regresoReceipt = receiptFrom({operation_id: z.string(), unit_id: z.string(), unit_code: z.string(), station: z.string(), status: z.string(), revision: z.string(),
  rework_code: z.string().nullable(), shipments: z.array(z.object({unit: z.string(), shipment: z.string(), package: z.string().nullable()}))});

async function receiptOf(c, config, unitId, key, extra = {}) {
  const u = (await c.query(`SELECT pu.code,s.code AS station,pu.status,pu.revision::text AS revision FROM production_units pu
    JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id) WHERE pu.laboratory_id=$1 AND pu.id=$2`, [config.labId, unitId])).rows[0];
  return {operation_id: key, unit_id: unitId, unit_code: u.code, station: u.station, status: u.status, revision: u.revision, rework_code: null, ...extra};
}

// La lista de Producción › Unidades: las UP en flujo o listas y las entregadas en los últimos `dias` días.
// §13.17 (ajuste técnico, sin decisión): planificar esta consulta cuesta unos 15 ms en cada petición con una conexión caliente
// (y unos 40 ms en frío), casi tanto como ejecutarla, y PostgreSQL elige siempre un plan a la medida en modo `auto`. Va como
// sentencia preparada con nombre y con el plan genérico forzado SOLO para ella (SET LOCAL, que se devuelve a su valor
// enseguida; si la consulta falla, la transacción se deshace y el ajuste con ella): cada conexión la planifica una vez (al
// calentarse) y la reutiliza. El resultado no cambia; el plan genérico ejecuta en el mismo tiempo.
const FILTRO_UNIDADES_SQL=filtroUnidadesSql();
// El array de UP elegibles permite un recorrido del índice por conjuntos, en vez de
// miles de búsquedas dispersas o dos recorridos de toda la historia. OFFSET 0 conserva
// la búsqueda puntual del inicio por (laboratorio, UP, seq). Misma medición canónica.
const MEDICIONES_SQL = `WITH elegibles AS MATERIALIZED (SELECT pu.id FROM production_units pu WHERE ${FILTRO_UNIDADES_SQL}),
  eventos_medidos AS (SELECT e.unit_id,e.seq,e.type,e.at,
    max(e.seq) FILTER (WHERE e.type='entrada') OVER prev AS entrada,
    max(e.seq) FILTER (WHERE e.type='inicio') OVER prev AS inicio
    FROM production_unit_events e WHERE e.laboratory_id=$1
      AND e.unit_id=ANY(ARRAY(SELECT id FROM elegibles)) AND e.type IN ('entrada','inicio','salida')
    WINDOW prev AS (PARTITION BY e.unit_id ORDER BY e.seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)),
  mediciones AS (SELECT e.unit_id,count(*)::int AS visits,count(i.at)::int AS visits_started,
    coalesce(sum(extract(epoch FROM e.at-i.at)),0)::text AS process_seconds
    FROM eventos_medidos e LEFT JOIN LATERAL (SELECT i.at FROM production_unit_events i
      WHERE i.laboratory_id=$1 AND i.unit_id=e.unit_id AND i.seq=e.inicio AND i.type='inicio'
        AND e.inicio>coalesce(e.entrada,0) OFFSET 0) i ON true WHERE e.type='salida' GROUP BY e.unit_id)`;
// Materializar la proyección antes de unir mediciones evita que ORDER BY anime
// un bucle UP×visita de millones de pares. No cambia los planes de funciones de respaldo.
// Las tablas de Calidad/evidencia y los nodos de ruta se cuentan una sola vez,
// incluyendo las UP sin registros (coalesce a cero), dentro de la misma instantánea.
const CONTEOS_SQL=`nodos AS MATERIALIZED (SELECT route_id,version,count(*)::int AS total
    FROM route_nodes WHERE laboratory_id=$1 GROUP BY route_id,version),
  retrabajos AS MATERIALIZED (SELECT unit_id,count(*)::int AS total,count(*) FILTER(WHERE status<>'completado')::int AS abiertos
    FROM reworks WHERE laboratory_id=$1 AND unit_id IN (SELECT id FROM elegibles) GROUP BY unit_id),
  no_conformidades AS MATERIALIZED (SELECT unit_id,count(*)::int AS total,count(*) FILTER(WHERE status<>'cerrada')::int AS abiertas
    FROM nonconformities WHERE laboratory_id=$1 AND unit_id IN (SELECT id FROM elegibles) GROUP BY unit_id),
  evidencias AS MATERIALIZED (SELECT entity_id,count(*)::int AS total FROM attachments
    WHERE laboratory_id=$1 AND entity='unidad' AND withdrawn_at IS NULL AND entity_id IN (SELECT id FROM elegibles) GROUP BY entity_id),
  materiales AS MATERIALIZED (SELECT w.id AS work_id,${estadoMaterialesSql('w','sr.work_id=w.id')} AS estado
    FROM works w WHERE w.laboratory_id=$1 AND w.id=ANY(ARRAY(SELECT DISTINCT pu.work_id FROM production_units pu
      WHERE ${FILTRO_UNIDADES_SQL} AND pu.status NOT IN ('entregada','cancelada'))))`;
const baseUnidades=UNIDADES_SQL.replace(`${MEDICION_FLUJO_SQL} AS flow_measure,`,'')
  .replace(estadoMaterialesSql('pu','sr.work_id=pu.work_id'),'cntm.estado')
  .replace('(SELECT count(*) FROM route_nodes x WHERE x.laboratory_id=pu.laboratory_id AND x.route_id=pu.route_id AND x.version=pu.route_version)::int','coalesce(cntn.total,0)')
  .replace("(SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id)::int",'coalesce(cntr.total,0)')
  .replace("(SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id AND r.status<>'completado')::int",'coalesce(cntr.abiertos,0)')
  .replace("(SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=pu.laboratory_id AND x.unit_id=pu.id)::int",'coalesce(cntc.total,0)')
  .replace("(SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=pu.laboratory_id AND x.unit_id=pu.id AND x.status<>'cerrada')::int",'coalesce(cntc.abiertas,0)')
  .replace("(SELECT count(*) FROM attachments a WHERE a.laboratory_id=pu.laboratory_id AND a.entity='unidad' AND a.entity_id=pu.id AND a.withdrawn_at IS NULL)::int",'coalesce(cnte.total,0)')
  + ` LEFT JOIN nodos cntn ON (cntn.route_id,cntn.version)=(pu.route_id,pu.route_version)
      LEFT JOIN retrabajos cntr ON cntr.unit_id=pu.id LEFT JOIN no_conformidades cntc ON cntc.unit_id=pu.id
      LEFT JOIN evidencias cnte ON cnte.entity_id=pu.id LEFT JOIN materiales cntm ON cntm.work_id=pu.work_id`;
const proyeccionUnidades=baseUnidades
  .replace(' FROM production_units pu',`,pu.unit_number AS __unit_number,
    CASE WHEN pu.delivered_at IS NOT NULL THEN extract(epoch FROM pu.delivered_at-pu.created_at)::text END AS __cycle_seconds FROM production_units pu`);
const LISTA_UNIDADES_SQL = `${MEDICIONES_SQL}, ${CONTEOS_SQL}, unidades AS MATERIALIZED (${proyeccionUnidades} WHERE ${FILTRO_UNIDADES_SQL})
  SELECT u.*,json_build_object(
    'visits',coalesce(md.visits,0),'visits_started',coalesce(md.visits_started,0),'process_seconds',coalesce(md.process_seconds,'0'),
    'cycle_seconds',u.__cycle_seconds) AS flow_measure
  FROM unidades u LEFT JOIN mediciones md ON md.unit_id=u.unit_id ORDER BY u.__unit_number`;
const LISTA_UNIDADES_D20_SQL=LISTA_UNIDADES_SQL.replace(estadoMaterialesSql('w','sr.work_id=w.id'),
  estadoMaterialesSql('w','sr.work_id=w.id',{proyeccionD20:true}));
// Resumen/corte sin entregadas: conservan todas sus medidas globales, pero no
// necesitan decisiones, operador ni último evento de las filas que no devolverán.
const sinDetalleEntregadas=sql=>[INSPECCION_SQL,EVENTO_SQL,TECNICO_SQL].reduce((text,expr)=>
  text.replace(expr,`CASE WHEN pu.status='entregada' THEN NULL ELSE ${expr} END`),sql);
const lecturasUnidades=new WeakMap();
// Lectura incremental de la lista de UP (LIS-30, opción 1, David 2026-12-08): con la ventana de 30 días llena (≈10 800 UP
// en la copia de 26 000 órdenes) releer todas las filas tras cada escritura costaba ≈1,4 s de base por producción. La
// última lista producida queda como base con su instantánea; la siguiente producción relee solo las UP que marcaron
// cambios (unit_changes: UP, orden o trabajo) desde esa instantánea, quita las que salieron de la ventana por tiempo y
// conserva el resto. Cualquier marca global, otra instancia de PostgreSQL, marcas no válidas, una instantánea que no
// incluya a la base o un aislamiento distinto de REPEATABLE READ vuelven a la lectura completa. Una transacción con
// escrituras propias (el corte de quien acaba de escribir) lee incremental, pero su resultado no queda como base. Las filas no dependen
// del reloj (solo la pertenencia a la ventana), así que el resultado es idéntico al de la lectura completa;
// ERP_UNIDADES_VERIFICAR=1 lo comprueba en cada producción (pruebas).
const basesUnidades=new WeakMap();
const DELTA_MAXIMO=2000,BASES_MAXIMAS=4;
const incremental={completas:0,incrementales:0,filas_releidas:0,motivos:{}};
export const estadisticasUnidadesIncrementales=()=>structuredClone(incremental);
const FILTRO_DELTA_SQL=`${FILTRO_UNIDADES_SQL} AND pu.id=ANY($4::uuid[])`;
const conDelta=sql=>{
  const n=sql.split(FILTRO_UNIDADES_SQL).length-1;
  if(n<2)throw new Error('Consulta de UP sin filtro de elegibles');
  return sql.replaceAll(FILTRO_UNIDADES_SQL,FILTRO_DELTA_SQL);
};
const contarMotivo=m=>{incremental.motivos[m]=(incremental.motivos[m]??0)+1;};
async function leerBaseUnidades(c,config,dias,detalleEntregadas,base,catalogo,salida={}) {
  const fallar=m=>{contarMotivo(m);salida.motivo=m;return null;};
  if(!base)return fallar('sin_base');
  // DDL, disparadores o base distinta (la huella del catálogo de la caché): las marcas no cubren esos cambios.
  if(!catalogo)return fallar('sin_huella');
  if(catalogo!==base.catalogo)return fallar('catalogo');
  const estado=(await c.query(`SELECT current_setting('transaction_isolation') AS aislamiento,pg_current_snapshot()::text AS instantanea,
    pg_postmaster_start_time()::text AS instancia,pg_current_xact_id_if_assigned() IS NOT NULL AS escribio`)).rows[0];
  if(!['repeatable read','serializable'].includes(estado.aislamiento))return fallar('aislamiento');
  if(estado.instancia!==base.instancia)return fallar('instancia');
  if(!(await c.query(UNIDADES_DISPONIBLE_SQL)).rows[0].disponible)return fallar('marcas_no_disponibles');
  const delta=(await c.query(`SELECT public.unit_change_valid() AS valida,transaction_timestamp()>=$5::timestamptz AS reloj,
    pg_snapshot_xmax($2::pg_snapshot)>=pg_snapshot_xmax($3::pg_snapshot) AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($2::pg_snapshot) x
      WHERE x<pg_snapshot_xmax($3::pg_snapshot) AND pg_visible_in_snapshot(x,$3::pg_snapshot)) AS incluye,
    coalesce((SELECT json_agg(DISTINCT jsonb_build_array(h.scope_kind,h.scope_id)) FROM public.unit_changes h
      WHERE h.laboratory_id=$1 AND h.instance_started=$4::timestamptz AND h.transaction_id>=pg_snapshot_xmin($3::pg_snapshot)
        AND NOT pg_visible_in_snapshot(h.transaction_id,$3::pg_snapshot)),'[]') AS marcas`,
    [config.labId,estado.instantanea,base.instantanea,base.instancia,base.ahora])).rows[0];
  if(!delta.valida)return fallar('marcas_no_validas');
  // Con un reloj anterior al de la base la ventana sería más amplia que la suya: lectura completa.
  if(!delta.reloj)return fallar('reloj_anterior');
  if(!delta.incluye)return fallar('instantanea_anterior');
  const porTipo={global:[],order:[],work:[],unit:[]};
  for(const [tipo,id] of delta.marcas)porTipo[tipo].push(id);
  if(porTipo.global.length)return fallar('marca_global');
  // La validez de la proyección de materiales (D20) decide la variante de la consulta; si cambió, lectura completa.
  const valida=await proyeccionMaterialesValida(c,config);
  if(valida!==base.valida)return fallar('proyeccion_materiales');
  const {ids,salen}=(await c.query(`SELECT
    coalesce((SELECT array_agg(DISTINCT pu.id) FROM production_units pu WHERE pu.laboratory_id=$1
      AND (pu.id=ANY($2::uuid[]) OR pu.order_id=ANY($3::uuid[]) OR pu.work_id=ANY($4::uuid[]))),'{}') AS ids,
    coalesce((SELECT array_agg(pu.id) FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.status='entregada'
      AND pu.delivered_at>$5::timestamptz-make_interval(days=>$6) AND pu.delivered_at<=transaction_timestamp()-make_interval(days=>$6)),'{}') AS salen`,
    [config.labId,porTipo.unit,porTipo.order,porTipo.work,base.ahora,dias])).rows[0];
  const releer=[...new Set([...ids,...porTipo.unit])];
  if(releer.length>DELTA_MAXIMO)return fallar('delta_grande');
  const filas=new Map(base.filas),numeros=new Map(base.numeros);
  for(const id of [...releer,...salen]){filas.delete(id);numeros.delete(id);}
  if(releer.length){
    const r=await consultaListaUnidades(c,config,dias,{detalleEntregadas,valida,ids:releer});
    for(const row of r.rows){numeros.set(row.unit_id,row.__unit_number);delete row.__unit_number;delete row.__cycle_seconds;filas.set(row.unit_id,row);}
  }
  incremental.incrementales++;incremental.filas_releidas+=releer.length;salida.releidas=releer.length;
  // Con escrituras propias el resultado vale para esta transacción, pero no como base: podrían deshacerse.
  return {filas,numeros,valida,instantanea:estado.escribio?null:estado.instantanea,instancia:estado.instancia};
}
const ordenarFilas=(filas,numeros)=>[...filas.values()].sort((a,b)=>numeros.get(a.unit_id)-numeros.get(b.unit_id));
const unidadesSinImportes=new WeakMap();
export function sinImportesUnidades(rows) {
  // listaUnidades publica árboles JSON congelados. La identidad del arreglo
  // identifica exactamente la fuente; no depende de actor, reloj ni vigencia.
  if(!Object.isFrozen(rows))return rows.map(({amount_share,...row})=>row);
  let items=unidadesSinImportes.get(rows);
  if(!items){
    items=Object.freeze(rows.map(({amount_share,...row})=>Object.freeze(row)));
    unidadesSinImportes.set(rows,items);
  }
  return items;
}
export async function listaUnidades(c,config,dias,{detalleEntregadas=true}={}) {
  let cache=lecturasUnidades.get(config);
  if(!cache){cache=crearCacheLectura({nombre:'unidades',limite:4,fuente:'unidades',vigencia:value=>value.vence_ms,vigenciaDesde:value=>value.desde_ms});lecturasUnidades.set(config,cache);}
  const {ahora}=(await c.query('SELECT (extract(epoch FROM transaction_timestamp())*1000)::text AS ahora')).rows[0];
  let bases=basesUnidades.get(config);
  if(!bases){bases=new Map();basesUnidades.set(config,bases);}
  const claveBase=`${dias}:${detalleEntregadas}`;
  const result=await cache(c,{lab:config.labId,tz:config.laboratoryTimezone,dias,detalleEntregadas,ahora},async(client,_ctx,info)=>{
    const catalogo=info?.catalogo??null;
    const bounds=(await client.query(`SELECT
      (extract(epoch FROM (SELECT min(delivered_at)+make_interval(days=>$2) FROM production_units WHERE laboratory_id=$1 AND status='entregada'
        AND delivered_at>transaction_timestamp()-make_interval(days=>$2)))*1000)::text AS vence,
      (extract(epoch FROM (SELECT max(delivered_at)+make_interval(days=>$2) FROM production_units WHERE laboratory_id=$1 AND status='entregada'
        AND delivered_at<=transaction_timestamp()-make_interval(days=>$2)))*1000)::text AS desde`,[config.labId,dias])).rows[0];
    const {ahora:ahoraTexto}=(await client.query('SELECT transaction_timestamp()::text AS ahora')).rows[0];
    const salida={};
    let base=await leerBaseUnidades(client,config,dias,detalleEntregadas,bases.get(claveBase),catalogo,salida);
    if(!base){
      incremental.completas++;
      const estado=(await client.query(`SELECT current_setting('transaction_isolation') AS aislamiento,pg_current_snapshot()::text AS instantanea,
        pg_postmaster_start_time()::text AS instancia,pg_current_xact_id_if_assigned() IS NOT NULL AS escribio`)).rows[0];
      const valida=await proyeccionMaterialesValida(client,config);
      const r=await consultaListaUnidades(client,config,dias,{detalleEntregadas,valida});
      const filas=new Map(),numeros=new Map();
      for(const row of r.rows){numeros.set(row.unit_id,row.__unit_number);delete row.__unit_number;delete row.__cycle_seconds;filas.set(row.unit_id,row);}
      // Sirve de base solo una lectura en REPEATABLE READ (fuera de él la instantánea cambia por sentencia), con huella de
      // catálogo y de una transacción sin escrituras propias (que podrían deshacerse sin dejar marca).
      base=['repeatable read','serializable'].includes(estado.aislamiento)&&catalogo&&!estado.escribio
        ?{filas,numeros,valida,instantanea:estado.instantanea,instancia:estado.instancia}:{filas,numeros,valida};
    }
    const rows=ordenarFilas(base.filas,base.numeros);
    trazaIncremental('unidades',{modo:salida.motivo?'completa':'incremental',motivo:salida.motivo??null,
      releidas:salida.motivo?rows.length:salida.releidas??0,filas:rows.length});
    if(process.env.ERP_UNIDADES_VERIFICAR==='1'){
      const completa=(await listaUnidadesCanonica(client,config,dias,{detalleEntregadas})).rows;
      const a=JSON.stringify(completa),b=JSON.stringify(rows);
      if(a!==b)throw new Error(`Lista incremental de UP distinta de la completa (${rows.length} contra ${completa.length} filas)`);
    }
    if(base.instantanea){
      const anterior=bases.get(claveBase);
      if(!anterior&&bases.size>=BASES_MAXIMAS)bases.delete(bases.keys().next().value);
      // La base solo avanza: un productor lento con una instantánea anterior no la reemplaza.
      if(!anterior||anterior.instancia!==base.instancia||(await incluyeInstantaneaTexto(client,base.instantanea,anterior.instantanea)))
        {bases.delete(claveBase);bases.set(claveBase,{...base,ahora:ahoraTexto,catalogo});}
    }
    return congelarLectura({rows,
      vence_ms:bounds.vence===null?Infinity:Math.floor(Number(bounds.vence))-1,desde_ms:bounds.desde===null?-Infinity:Math.ceil(Number(bounds.desde))+1});
  });
  return {rows:result.rows};
}

async function incluyeInstantaneaTexto(c,actual,anterior) {
  return (await c.query(`SELECT pg_snapshot_xmax($1::pg_snapshot)>=pg_snapshot_xmax($2::pg_snapshot)
    AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($1::pg_snapshot) x
      WHERE x<pg_snapshot_xmax($2::pg_snapshot) AND pg_visible_in_snapshot(x,$2::pg_snapshot)) AS incluye`,[actual,anterior])).rows[0].incluye;
}

async function proyeccionMaterialesValida(c,config) {
  const {acceso}=(await c.query(`SELECT
    has_function_privilege(current_user,'public.health_material_valid(uuid)','EXECUTE')
    AND has_function_privilege(current_user,'public.health_material_fingerprint()','EXECUTE')
    AND has_table_privilege(current_user,'public.health_material_state','SELECT')
    AND has_table_privilege(current_user,'public.health_material_facts','SELECT') AS acceso`)).rows[0];
  return acceso ? (await c.query('SELECT public.health_material_valid($1) AS valida',[config.labId])).rows[0].valida : false;
}

async function listaUnidadesCanonica(c, config, dias,{detalleEntregadas=true}={}) {
  const valida=await proyeccionMaterialesValida(c,config);
  const r=await consultaListaUnidades(c,config,dias,{detalleEntregadas,valida});
  for(const row of r.rows){delete row.__unit_number;delete row.__cycle_seconds;}
  return r;
}

async function consultaListaUnidades(c,config,dias,{detalleEntregadas,valida,ids=null}) {
  await c.query('SET LOCAL plan_cache_mode = force_generic_plan');
  const base=valida ? LISTA_UNIDADES_D20_SQL : LISTA_UNIDADES_SQL;
  const sql=ids?conDelta(base):base;
  const traceStart=process.env.P7_PHASE_TRACE==='1'?performance.now():null;
  const r = await c.query({name: `produccion-lista-unidades${valida?'-d20':''}${detalleEntregadas?'':'-metricas'}${ids?'-delta':''}`,
    text: detalleEntregadas ? sql : sinDetalleEntregadas(sql), values: ids?[config.labId, dias, config.laboratoryTimezone,ids]:[config.labId, dias, config.laboratoryTimezone]});
  if(traceStart!==null){
    try{console.info(JSON.stringify({event:'p7_units_sql_trace',scope:'client_roundtrip_including_decode',
      ms:Math.round((performance.now()-traceStart)*1000)/1000,rows:r.rows.length,
      material_projection_valid:valida,delivered_detail:detalleEntregadas,delta:ids?ids.length:null}));}
    catch{/* La instrumentación nunca altera la lectura. */}
  }
  await c.query('SET LOCAL plan_cache_mode TO DEFAULT');
  return r;
}

export async function leerUnidadesDeOrden(c, config, auth, orderId, unitId) {
  const items = (await c.query(`${UNIDADES_SQL} WHERE pu.laboratory_id=$1 AND ${unitId ? 'pu.id=$2' : 'pu.order_id=$2'} ORDER BY pu.unit_number`,
    [config.labId,unitId ?? orderId,config.laboratoryTimezone])).rows;
  if (!ECONOMIA.some(p=>labScope(auth,p))) for (const it of items) delete it.amount_share;
  return {items,pending:[],now:(await c.query(`SELECT ${isoText('clock_timestamp()')} AS now`)).rows[0].now,today:await labToday(c,config)};
}

const estructurasPorConfiguracion=new WeakMap();
export async function leerEstructura(c, config, req, auth) {
    let cache=estructurasPorConfiguracion.get(config);
    if(!cache){cache=crearCacheLectura({nombre:'estructura',limite:4});estructurasPorConfiguracion.set(config,cache);}
    const base=await cache(c,{lab:config.labId},async client=>congelarLectura(await leerEstructuraCanonica(client,config)));
    // El ámbito económico se autoriza en esta petición; nunca forma parte
    // de la estructura común que pueden reutilizar los otros perfiles.
    const costos=ambito('produccion.costos');
    const payload=costos.leer.some(p=>labScope(auth,p))?(await currentSettings(c,config,'produccion.costos'))?.payload??null:undefined;
    return {...base,settings:{...base.settings,'produccion.costos':payload},costs_visible:payload!==undefined};
}

async function leerEstructuraCanonica(c, config) {
    const stations = (await c.query(`SELECT s.id,s.code,s.label,s.kind,s.ordinal,s.on_board,s.active,s.revision::text AS revision,u.display_name AS responsible,s.responsible_user_id
      FROM stations s LEFT JOIN users u ON (u.laboratory_id,u.id)=(s.laboratory_id,s.responsible_user_id) WHERE s.laboratory_id=$1 ORDER BY s.ordinal,s.code`, [config.labId])).rows;
    const lines = (await c.query('SELECT id,code,label,active FROM production_lines WHERE laboratory_id=$1 ORDER BY code', [config.labId])).rows;
    const routes = (await c.query(`SELECT r.id,r.code,r.name,r.variant,r.active,r.revision::text AS revision,pl.code AS line_code,
      (SELECT json_agg(json_build_object('version',v.version,'status',v.status,'notes',v.notes,'created_at',${isoText('v.created_at')},'published_at',${isoText('v.published_at')},
        'created_by',cu.display_name) ORDER BY v.version) FROM route_versions v JOIN users cu ON (cu.laboratory_id,cu.id)=(v.laboratory_id,v.created_by)
        WHERE v.laboratory_id=r.laboratory_id AND v.route_id=r.id) AS versions
      FROM production_routes r JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id) WHERE r.laboratory_id=$1 ORDER BY r.code`, [config.labId])).rows;
    const nodes = (await c.query(`SELECT n.route_id,n.version,n.ordinal,n.node_code,n.label,n.node_type,n.estimated_minutes,s.code AS station_code
      FROM route_nodes n JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE n.laboratory_id=$1 ORDER BY n.route_id,n.version,n.ordinal`, [config.labId])).rows;
    for (const r of routes) r.nodes = nodes.filter(n => n.route_id === r.id).map(({route_id, ...n}) => n);
    const routing = (await c.query(`SELECT r.catalog_item_id,cv.display_name,ci.category,pl.code AS line_code,pr.code AS route_code,r.route_id
      FROM catalog_item_routing r JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(r.laboratory_id,r.catalog_item_id)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
      JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id) JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(r.laboratory_id,r.route_id)
      WHERE r.laboratory_id=$1 ORDER BY cv.display_name`, [config.labId])).rows;
    const settings = {};
    // laboratorio.operacion: el inicio de semana agrupa el mapa de calor semanal (como en Inteligencia).
    for (const scope of ['produccion.plazos', 'produccion.capacidad', 'produccion.restricciones', 'produccion.tablero', 'produccion.acciones_restriccion',
      'laboratorio.operacion']) {
      settings[scope] = (await currentSettings(c, config, scope))?.payload ?? null;
    }
    // Tiempos de producción (187): minutos efectivos por nodo y tiempos propios por producto.
    const product_times = aplicarTiempos(routes, await leerTiempos(c, config.labId), settings['produccion.plazos']?.jornada_horas ?? null);
    return {stations, lines, routes, routing, product_times, settings};
}

export async function leerUnidades(c, config, req, auth,opciones={}) {
    const q = parse(z.strictObject({dias_entregadas: z.coerce.number().int().min(0).max(3650).optional().default(30)}), req.query ?? {});
    const now = (await c.query(`SELECT ${isoText('transaction_timestamp()')} AS now`)).rows[0].now;
    const rows = (await listaUnidades(c, config, q.dias_entregadas,opciones)).rows;
    const economia = ECONOMIA.some(p => labScope(auth, p));
    const items=economia?rows:sinImportesUnidades(rows);
    // Trabajos aún sin incorporar (órdenes en revisión o aprobadas): visibles en el tablero, sin acciones de flujo.
    const pending = (await c.query(`SELECT o.id AS order_id,oa.folio,oa.review_status,
      oa.priority AS priority,
      h.patient_reference,d.display_name AS dentist_name,
      cu.display_name AS customer_name,w.id AS work_id,w.position,wv.catalog_item_id,cv.display_name AS work_name,ci.category,${isoText('o.submitted_at')} AS submitted_at,
      CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END::text AS committed_due_date
      FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
      LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      JOIN works w ON (w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      LEFT JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)
      JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL AND o.contract_version=2 AND w.retired_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id)
      ORDER BY o.submitted_at,o.id,w.position,w.id`, [config.labId])).rows;
    const today = (await c.query('SELECT (transaction_timestamp() AT TIME ZONE $1)::date::text AS d',[config.laboratoryTimezone])).rows[0].d;
    // Procesadas hoy por estación: salidas de la estación y, en Entrega, las entregas (su cierre).
    const processedToday = (await c.query(`SELECT s.code,count(*)::int AS n FROM production_unit_events e JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.from_station_id)
      WHERE e.laboratory_id=$1 AND e.type IN ('salida','entregada') AND e.at>=($3::date::timestamp AT TIME ZONE $2) AND e.at<(($3::date+1)::timestamp AT TIME ZONE $2)
      GROUP BY s.code`, [config.labId, config.laboratoryTimezone, today])).rows;
    return {now, today, items, pending, processed_today: Object.fromEntries(processedToday.map(r => [r.code, r.n])), economy_visible: economia};
}

const historialesPorConfiguracion=new WeakMap();
export async function leerHistorial(c, config, req, auth) {
    const q=parse(z.strictObject({dias:z.coerce.number().int().min(1).max(365).optional().default(30)}),req.query??{});
    let cache=historialesPorConfiguracion.get(config);
    if(!cache){cache=crearCacheLectura({nombre:'historial',limite:4,fuente:'historial',vigencia:r=>r.vence,vigenciaDesde:r=>r.desde});historialesPorConfiguracion.set(config,cache);}
    const t=(await c.query(`SELECT (extract(epoch FROM transaction_timestamp())*1000)::text AS ahora,
      (transaction_timestamp() AT TIME ZONE $1)::date::text AS hoy`,[config.laboratoryTimezone])).rows[0];
    const result=await cache(c,{lab:config.labId,tz:config.laboratoryTimezone,dias:q.dias,hoy:t.hoy,ahora:t.ahora},async(client,_ctx,info)=>{
      // Todas las ventanas del historial son de días completos del laboratorio (hoy y los dias-1 anteriores): el resultado
      // solo cambia con escrituras (marcas de history_changes) o al cambiar el día. Antes el flujo y el tiempo por estación
      // usaban el instante ahora−dias y la entrada vencía cada vez que un evento salía de la ventana (≈2 100 recálculos por
      // hora con la copia de 26k en Railway, 2026-12-04).
      const bounds=(await client.query(`SELECT (extract(epoch FROM ($1::date+1)::timestamp AT TIME ZONE $2)*1000)::text AS vence,
        (extract(epoch FROM $1::date::timestamp AT TIME ZONE $2)*1000)::text AS desde`,[t.hoy,config.laboratoryTimezone])).rows[0];
      // LIS-30 sprint 4 (264): los días cerrados se reutilizan mientras ninguna escritura toque antes de hoy.
      return {data:await historialPorDias(client,config,{dias:q.dias,hoy:t.hoy,catalogo:info?.catalogo??null,
        completa:x=>leerHistorialCanonico(x,config,{query:q},auth)}),
        vence:Math.floor(Number(bounds.vence))-1,desde:Math.ceil(Number(bounds.desde))+1};
    });
    return result.data;
}

async function leerHistorialCanonico(c, config, req, auth) {
    const q = parse(z.strictObject({dias: z.coerce.number().int().min(1).max(365).optional().default(30)}), req.query ?? {});
    const tz = config.laboratoryTimezone;
    // Un recorrido por tabla en la ventana (rango de instantes sobre los índices de fecha) agrupado por día del laboratorio, en
    // lugar de una subconsulta por día que recorría toda la historia (H-12, PRU-05). Mismos valores por día.
    const days = (await c.query(`WITH b AS (SELECT (transaction_timestamp() AT TIME ZONE $2)::date AS hoy),
      d AS (SELECT generate_series(b.hoy-($3::int-1),b.hoy,'1 day')::date AS day FROM b),
      w AS (SELECT (b.hoy-($3::int-1))::timestamp AT TIME ZONE $2 AS ini,(b.hoy+1)::timestamp AT TIME ZONE $2 AS fin FROM b),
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
      FROM d LEFT JOIN ev ON ev.day=d.day LEFT JOIN rw ON rw.day=d.day LEFT JOIN nc ON nc.day=d.day LEFT JOIN en ON en.day=d.day ORDER BY d.day`,
    [config.labId, tz, q.dias])).rows;
    // Los límites de cada ventana se toman del inicio de la transacción: PostgreSQL los conoce al planear y
    // usa el índice por fecha de los eventos; con clock_timestamp(), que es volátil, recorría todos los eventos (H-12).
    const stationFlow = (await c.query(`SELECT s.code,(e.at AT TIME ZONE $2)::date::text AS day,e.type,count(*)::int AS n FROM production_unit_events e
      JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,coalesce(e.from_station_id,e.to_station_id))
      WHERE e.laboratory_id=$1 AND e.type IN ('entrada','salida','regreso')
        AND e.at>=(((transaction_timestamp() AT TIME ZONE $2)::date-($3::int-1))::timestamp AT TIME ZONE $2)
      GROUP BY s.code,day,e.type ORDER BY day,s.code,e.type`, [config.labId, tz, q.dias])).rows;
    // Tiempo real por estación (salida − entrada del mismo paso), en horas.
    const stationTimes = (await c.query(`SELECT s.code,round(avg(extract(epoch FROM sal.at-ent.at)/3600)::numeric,2)::text AS avg_hours,count(*)::int AS samples
      FROM production_unit_events sal JOIN LATERAL (SELECT e.at FROM production_unit_events e WHERE e.laboratory_id=sal.laboratory_id AND e.unit_id=sal.unit_id
        AND e.type='entrada' AND e.seq<sal.seq ORDER BY e.seq DESC LIMIT 1) ent ON true
      JOIN stations s ON (s.laboratory_id,s.id)=(sal.laboratory_id,sal.from_station_id)
      WHERE sal.laboratory_id=$1 AND sal.type='salida'
        AND sal.at>=(((transaction_timestamp() AT TIME ZONE $3)::date-($2::int-1))::timestamp AT TIME ZONE $3) GROUP BY s.code ORDER BY s.code`, [config.labId, q.dias, tz])).rows;
    // Trabajo en proceso al cierre de cada día: UP creadas hasta ese cierre y no entregadas (ni canceladas) todavía a esa hora.
    // El del primer día se cuenta una vez; cada día siguiente suma las UP creadas ese día y resta las cerradas (entregadas o
    // canceladas) ese día, en lugar de recorrer todas las UP por cada día.
    const wip = (await c.query(`WITH b AS (SELECT (transaction_timestamp() AT TIME ZONE $2)::date AS hoy),
      d AS (SELECT generate_series(b.hoy-($3::int-1),b.hoy,'1 day')::date AS day FROM b),
      w AS (SELECT (b.hoy-($3::int-1)+1)::timestamp AT TIME ZONE $2 AS fin0 FROM b),
      u AS (SELECT pu.created_at,least(pu.delivered_at,pu.cancelled_at) AS cierre FROM production_units pu WHERE pu.laboratory_id=$1),
      base AS (SELECT count(*) AS n FROM u,w WHERE u.created_at<w.fin0 AND (u.cierre IS NULL OR u.cierre>=w.fin0)),
      delta AS (SELECT x.day,sum(x.k) AS k FROM (SELECT (u.created_at AT TIME ZONE $2)::date AS day,1 AS k FROM u,w WHERE u.created_at>=w.fin0
          UNION ALL SELECT (u.cierre AT TIME ZONE $2)::date,-1 FROM u,w WHERE u.cierre>=w.fin0) x GROUP BY x.day)
      SELECT d.day::text AS day,(base.n+sum(coalesce(delta.k,0)) OVER (ORDER BY d.day))::int AS wip
      FROM d CROSS JOIN base LEFT JOIN delta ON delta.day=d.day ORDER BY d.day`, [config.labId, tz, q.dias])).rows;
    const wipByDay = Object.fromEntries(wip.map(r => [r.day, r.wip]));
    for (const d of days) d.wip_close = wipByDay[d.day] ?? 0;
    const todayHourly = (await c.query(`SELECT extract(hour FROM e.at AT TIME ZONE $2)::int AS hour,count(*)::int AS n FROM production_unit_events e
      WHERE e.laboratory_id=$1 AND e.type='entregada' AND e.at>=((transaction_timestamp() AT TIME ZONE $2)::date::timestamp AT TIME ZONE $2)
        AND e.at<(((transaction_timestamp() AT TIME ZONE $2)::date+1)::timestamp AT TIME ZONE $2) GROUP BY 1 ORDER BY 1`, [config.labId, tz])).rows;
    return {days, station_flow: stationFlow, station_times: stationTimes, today_hourly: todayHourly};
}

export async function leerTrazabilidad(c,config,req,completa=false) {
    const q = parse(z.strictObject({unit_id: uuid.optional(), q: z.string().trim().max(80).optional()}), req.query ?? {});
    // Sin búsqueda de texto se eligen primero los 500 registros más recientes con UP (de la pedida, si la hay) y solo a ellos se
    // les unen sus datos (H-12, PRU-07): cada registro tiene a lo sumo una UP (un trabajo, una UP) y las demás uniones son llaves
    // foráneas obligatorias, así que el resultado es el mismo sin armar toda la historia. La búsqueda de texto recorre todo.
    const recientes = q.q || completa ? '' : `,mp AS (SELECT m.* FROM m WHERE EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=m.laboratory_id AND pu.work_id=m.work_id
        AND ($2::uuid IS NULL OR pu.id=$2)) ORDER BY m.created_at DESC,m.id DESC LIMIT 501)`;
    const items = (await c.query(`WITH m AS (
        SELECT id,laboratory_id,work_id,sku_id,lot_id,movement_type,quantity,unit,created_at,actor_id,reason FROM stock_movements
        WHERE laboratory_id=$1 AND movement_type IN ('surtido','consumo','devolucion','merma')
        UNION ALL
        SELECT id,laboratory_id,work_id,sku_id,lot_id,'consumo_custodia',-quantity,unit,created_at,created_by,note FROM inventory_consumptions
        WHERE laboratory_id=$1 AND movement_id IS NULL
        UNION ALL
        -- D15 (051): lo corregido de un consumo deja de ser consumo (regresa al almacén o a la custodia).
        SELECT cc.id,cc.laboratory_id,co.work_id,co.sku_id,co.lot_id,'consumo_corregido',cc.quantity,co.unit,cc.created_at,cc.created_by,cc.reason
        FROM inventory_capture_corrections cc JOIN inventory_consumptions co ON (co.laboratory_id,co.id)=(cc.laboratory_id,cc.consumption_id)
        WHERE cc.laboratory_id=$1 AND cc.kind='consumo')${recientes}
      SELECT m.id,pu.id AS unit_id,pu.code AS unit_code,oa.folio,cv.display_name AS work_name,sk.code AS sku_code,sk.display_name AS sku_name,
      l.code AS lot_code,l.expires_at::text AS lot_expires,m.movement_type,(-m.quantity)::text AS quantity,m.unit,${isoText('m.created_at')} AS created_at,u.display_name AS actor,m.reason
      FROM ${q.q || completa ? 'm' : 'mp'} m JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(m.laboratory_id,m.work_id)
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
      JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      JOIN skus sk ON (sk.laboratory_id,sk.id)=(m.laboratory_id,m.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id)
      JOIN users u ON (u.laboratory_id,u.id)=(m.laboratory_id,m.actor_id)
      WHERE ($2::uuid IS NULL OR pu.id=$2)
        AND ($3::text IS NULL OR pu.code ILIKE $3 OR oa.folio ILIKE $3 OR sk.code ILIKE $3 OR sk.display_name ILIKE $3 OR l.code ILIKE $3)
      ORDER BY m.created_at DESC,m.id DESC ${completa ? '' : 'LIMIT 501'}`, [config.labId, q.unit_id ?? null, q.q ? `%${q.q}%` : null])).rows;
    // Reservas pendientes de surtir (demanda congelada de la orden) para ver lo que falta por UP.
    const pendientes = (await c.query(`SELECT pu.id AS unit_id,pu.code AS unit_code,oa.folio,sk.code AS sku_code,sk.display_name AS sku_name,
      sr.quantity::text AS quantity,sr.fulfilled::text AS fulfilled,sr.unit,sr.status
      FROM stock_reservations sr JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(sr.laboratory_id,sr.work_id)
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) JOIN skus sk ON (sk.laboratory_id,sk.id)=(sr.laboratory_id,sr.sku_id)
      WHERE sr.laboratory_id=$1 AND sr.status IN ('reservada','faltante') AND pu.status IN ('en_flujo','lista') AND ($2::uuid IS NULL OR pu.id=$2)
        AND ($3::text IS NULL OR pu.code ILIKE $3 OR oa.folio ILIKE $3 OR sk.code ILIKE $3 OR sk.display_name ILIKE $3)
      ORDER BY pu.unit_number,sk.code ${completa ? '' : 'LIMIT 501'}`, [config.labId, q.unit_id ?? null, completa && q.q ? `%${q.q}%` : null])).rows;
    return {items:completa ? items : items.slice(0,500),pendientes:completa ? pendientes : pendientes.slice(0,500),
      truncated:!completa && (items.length>500 || pendientes.length>500),consulta_path:'/api/v1/produccion/materiales/consultas'};
}

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  // Verifica acceso al laboratorio sin ejecutar el tablero completo durante el arranque.
  app.calentarConexion?.(c => c.query('SELECT id FROM production_units WHERE laboratory_id=$1 LIMIT 1', [config.labId]));

  read('/api/v1/produccion/estructura', LEER, (c, req, auth) => leerEstructura(c, config, req, auth));
  read('/api/v1/produccion/unidades', LEER, (c, req, auth) => leerUnidades(c, config, req, auth));
  read('/api/v1/produccion/unidades/:id/eventos', LEER, async (c, req) => {
    const {id} = parse(idParam, req.params);
    if (!(await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rowCount) throw new ApiError(404, 'NO_ENCONTRADO');
    const items = (await c.query(`SELECT e.seq,e.type,${isoText('e.at')} AS at,fs.code AS from_station,ts.code AS to_station,e.return_type,e.cause,e.note,
      u.display_name AS actor,sm.display_name AS technician,e.data
      FROM production_unit_events e JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id)
      LEFT JOIN stations fs ON (fs.laboratory_id,fs.id)=(e.laboratory_id,e.from_station_id) LEFT JOIN stations ts ON (ts.laboratory_id,ts.id)=(e.laboratory_id,e.to_station_id)
      LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(e.laboratory_id,e.technician_staff_id)
      WHERE e.laboratory_id=$1 AND e.unit_id=$2 ORDER BY e.seq`, [config.labId, id])).rows;
    return {items};
  });

  // Agregados diarios para analítica (rendimiento, plazos, retrabajo). Fechas en la zona del laboratorio.
  read('/api/v1/produccion/historial', LEER, (c, req, auth) => leerHistorial(c, config, req, auth));
  // Registro de eventos de todas las UP (auditoría del flujo) + evidencias adjuntas, con cursor estable.
  // Grupos del filtro «Eventos» de Historial (SPEC-PRODUCCION RP-36): Inspección y Regresos y retrabajo van por separado;
  // `calidad` sigue siendo la unión de los dos.
  const FEED_TIPOS = {asignacion: ['entrada'], proceso: ['inicio', 'salida'], inspeccion: ['calidad_aprobada', 'calidad_rechazada'],
    regreso: ['regreso', 'retrabajo_iniciado', 'retrabajo_completado'],
    calidad: ['calidad_aprobada', 'calidad_rechazada', 'regreso', 'retrabajo_iniciado', 'retrabajo_completado'], entrega: ['lista', 'entregada'], excepcion: ['excepcion', 'cancelada'],
    espera: ['espera_iniciada', 'espera_liberada'], evidencia: []};
  read('/api/v1/produccion/eventos', LEER, async (c, req) => {
    // `tipo` admite uno o varios grupos separados por coma (p. ej. «calidad,entrega,excepcion»): la unión de sus eventos.
    const grupos = z.string().transform(v => [...new Set(v.split(','))]).pipe(z.array(z.enum(Object.keys(FEED_TIPOS))).min(1).max(9));
    const q = parse(z.strictObject({tipo: grupos.optional(), q: z.string().trim().max(80).optional(), unit_id: uuid.optional(),
      cursor: cursorParam, limit: limitParam(200, 50)}), req.query ?? {});
    const codec = cursorFor({route: 'produccion-eventos', tipo: q.tipo ? [...q.tipo].sort().join(',') : undefined, q: q.q, unit: q.unit_id});
    const after = codec.decode(q.cursor, [AT, ID]);
    const tipos = q.tipo ? q.tipo.flatMap(g => FEED_TIPOS[g]) : null;
    const incluirEvidencias = !q.tipo || q.tipo.includes('evidencia');
    // Sin búsqueda de texto, la página se elige de los eventos y evidencias (por fecha, con su índice) antes de unirles sus datos
    // (H-12, PRU-07): cada evento tiene exactamente una UP, orden, trabajo y autor, así que el resultado es el mismo sin armar toda
    // la historia. La búsqueda de texto, que filtra por datos unidos, recorre todo como antes.
    const pagina = q.q ? '' : `pagina AS (SELECT x.id,x.k FROM (
        SELECT e.id,e.at,'e' AS k FROM production_unit_events e WHERE e.laboratory_id=$1 AND ($2::text[] IS NULL OR e.type=ANY($2::text[]))
          AND ($3::uuid IS NULL OR e.unit_id=$3) AND ($6::timestamptz IS NULL OR (e.at,e.id)<($6::timestamptz,$7::uuid))
        UNION ALL
        SELECT a.id,a.uploaded_at,'a' FROM attachments a WHERE a.laboratory_id=$1 AND a.entity='unidad' AND a.withdrawn_at IS NULL AND $4::boolean
          AND ($3::uuid IS NULL OR a.entity_id=$3) AND ($6::timestamptz IS NULL OR (a.uploaded_at,a.id)<($6::timestamptz,$7::uuid))
          AND EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=a.laboratory_id AND pu.id=a.entity_id)
        ORDER BY at DESC,id DESC LIMIT $8) x),`;
    const rows = (await c.query(`WITH ${pagina} feed AS (
        SELECT e.id,e.at,e.type,pu.id AS unit_id,pu.code AS unit_code,oa.folio,h.patient_reference,cv.display_name AS work_name,
          fs.code AS from_station,ts.code AS to_station,e.return_type,e.cause,e.note,u.display_name AS actor,sm.display_name AS technician,e.data
        FROM production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
        JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
        JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
        JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
        JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
        JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id)
        LEFT JOIN stations fs ON (fs.laboratory_id,fs.id)=(e.laboratory_id,e.from_station_id) LEFT JOIN stations ts ON (ts.laboratory_id,ts.id)=(e.laboratory_id,e.to_station_id)
        LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(e.laboratory_id,e.technician_staff_id)
        WHERE e.laboratory_id=$1 AND ($2::text[] IS NULL OR e.type=ANY($2::text[])) AND ($3::uuid IS NULL OR e.unit_id=$3)
          ${q.q ? '' : "AND e.id=ANY(ARRAY(SELECT id FROM pagina WHERE k='e'))"}
        UNION ALL
        SELECT a.id,a.uploaded_at,'evidencia',pu.id,pu.code,oa.folio,h.patient_reference,cv.display_name,NULL,s.code,NULL,NULL,a.file_name,u.display_name,NULL,
          jsonb_build_object('attachment_id',a.id,'file_name',a.file_name)
        FROM attachments a JOIN production_units pu ON (pu.laboratory_id,pu.id)=(a.laboratory_id,a.entity_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
        JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
        JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
        JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
        JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
        JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
        JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.uploaded_by)
        WHERE a.laboratory_id=$1 AND a.entity='unidad' AND a.withdrawn_at IS NULL AND $4::boolean AND ($3::uuid IS NULL OR a.entity_id=$3)
          ${q.q ? '' : "AND a.id=ANY(ARRAY(SELECT id FROM pagina WHERE k='a'))"})
      SELECT f.*,${isoText('f.at')} AS at_iso,${atText('f.at')} AS k_at FROM feed f
      WHERE ($5::text IS NULL OR f.unit_code ILIKE $5 OR f.folio ILIKE $5 OR f.patient_reference ILIKE $5 OR f.work_name ILIKE $5 OR f.actor ILIKE $5)
        AND ($6::timestamptz IS NULL OR (f.at,f.id)<($6::timestamptz,$7::uuid))
      ORDER BY f.at DESC,f.id DESC LIMIT $8`,
      [config.labId, tipos, q.unit_id ?? null, incluirEvidencias, q.q ? `%${q.q}%` : null, after?.[0] ?? null, after?.[1] ?? null, q.limit + 1])).rows;
    const out = page(rows, q.limit, codec, r => [r.k_at, r.id], ['k_at']);
    out.items = out.items.map(({at, at_iso, ...r}) => ({...r, at: at_iso}));
    // Totales de toda la historia (así los presenta la web: «todas las unidades»), cada uno con su recorrido más barato: los
    // conteos por índice y las últimas 24 h por rango de fecha, en lugar de dos conteos distintos ordenando todos los eventos.
    const resumen = (await c.query(`SELECT (SELECT count(*) FROM production_unit_events WHERE laboratory_id=$1)::int AS total,
      (SELECT count(*) FROM (SELECT DISTINCT unit_id FROM production_unit_events WHERE laboratory_id=$1) x)::int AS unidades,
      (SELECT count(*) FROM (SELECT DISTINCT actor_id FROM production_unit_events WHERE laboratory_id=$1) x)::int AS usuarios,
      (SELECT count(*) FROM production_unit_events WHERE laboratory_id=$1 AND at>statement_timestamp()-interval '24 hours')::int AS ultimas_24h`, [config.labId])).rows[0];
    return {...out, resumen};
  });

  // Trazabilidad de material por UP: movimientos de inventario (surtido, consumo, devolución, merma) del trabajo de la UP y el
  // consumo desde la custodia de producción (no mueve el almacén: el surtido ya entregó ese material al trabajo).
  read('/api/v1/produccion/trazabilidad', LEER, (c,req) => leerTrazabilidad(c,config,req));
  read('/api/v1/produccion/personal', LEER, async (c) => {
    const items = (await c.query(`SELECT sm.id,sm.employee_code,sm.display_name,sm.position,sm.operational_roles,sm.specialties,sm.active,si.code AS site_code
      FROM staff_members sm LEFT JOIN sites si ON (si.laboratory_id,si.id)=(sm.laboratory_id,sm.site_id) WHERE sm.laboratory_id=$1 ORDER BY sm.display_name`, [config.labId])).rows;
    return {items};
  });

  const participacion = z.strictObject({
    staff_id: uuid,
    complejidad: z.enum(['simple', 'media', 'alta']).optional(), evidencia: z.boolean().optional().default(false),
    completitud: z.enum(['completa', 'parcial']).optional().default('completa'), tiempo_min: z.number().int().min(0).max(10000).optional(),
  });

  async function validarPersonal(c, ids) {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return;
    const n = (await c.query('SELECT count(*)::int AS n FROM staff_members WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) AND active', [config.labId, unique])).rows[0].n;
    if (n !== unique.length) fail(422, 'DATOS_INVALIDOS', 'personal inexistente o inactivo');
  }

  command('/api/v1/produccion/unidades/:id/avance', {
    name: 'avanzarUnidad', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, technician_staff_id: uuid.nullable().optional().default(null), participacion: participacion.optional(), nota: optionalText(2000), motivo_pruebas: motivoCaptura().optional(), forzar_bloqueo: z.string().max(500).optional()}),
    // Declarar una participación pagable es registrar destajo: exige `destajo.registrar` además de operar el flujo,
    // igual que el registro en Destajo (ACC-07: permiso explícito por acción). Se comprueba antes de reservar la
    // operación, así el rechazo no avanza la UP ni escribe participación, eventos ni registro de operación.
    authorize: async ({auth, body}) => {
      if (body.participacion && !labScope(auth, 'destajo.registrar')) {
        throw new ApiError(403, 'NO_AUTORIZADO', 'NO_AUTORIZADO: declarar una participación de destajo exige destajo.registrar');
      }
      if (body.forzar_bloqueo !== undefined && !labScope(auth, 'produccion.supervisar')) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    receipt: unitReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      await validarPersonal(c, [body.technician_staff_id, body.participacion?.staff_id]);
      const unit = await unidadParaActualizar(c, config, params.id, body.expected_revision);
      const r = await avanzarUnidad(c, config, {unit, auth, operation: key, technician: body.technician_staff_id ?? body.participacion?.staff_id ?? null,
        // El disparador de la base (025/180) lee la persona de la clave `responsable_staff_id` del evento y la lista `colaboradores`.
        participacion: body.participacion ? {...body.participacion, responsable_staff_id: body.participacion.staff_id, colaboradores: []} : null, nota: body.nota, motivoPruebas: body.motivo_pruebas, forzar: body.forzar_bloqueo});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'produccion', entity: 'unidad', entityId: params.id, action: 'unidad_avanzada',
        data: {from: r.from.station_code, to: r.to.station_code}});
      return {status: 200, result: await receiptOf(c, config, params.id, key)};
    },
  });

  command('/api/v1/produccion/unidades/:id/adelanto', {
    name: 'moverUnidad', params: idParam, permissions: ['produccion.supervisar'],
    schema: z.strictObject({expected_revision: revision, to_node: z.number().int().min(1).max(200), motivo: shortText(500), motivo_pruebas: motivoCaptura().optional(), forzar_bloqueo: z.string().max(500).optional()}),
    receipt: unitReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const unit = await unidadParaActualizar(c, config, params.id, body.expected_revision);
      const r = await adelantarUnidad(c, config, {unit, auth, operation: key, toNode: body.to_node, motivo: body.motivo, motivoPruebas: body.motivo_pruebas, forzar: body.forzar_bloqueo});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'produccion', entity: 'unidad', entityId: params.id, action: 'unidad_adelantada',
        data: {from: r.from.station_code, to: r.to.station_code, motivo: body.motivo}});
      return {status: 200, result: await receiptOf(c, config, params.id, key)};
    },
  });

  command('/api/v1/produccion/unidades/:id/regreso', {
    name: 'regresarUnidad', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, to_node: z.number().int().min(1).max(200),
      tipo: z.enum(['retorno-operativo', 'retrabajo', 'correccion-ubicacion', 'movimiento-excepcional']), causa: shortText(500), nota: optionalText(2000), forzar_bloqueo: z.string().max(500).optional()}),
    receipt: regresoReceipt,
    authorize: async ({auth, body}) => {
      if (body.tipo === 'movimiento-excepcional' && !labScope(auth, 'produccion.supervisar')) throw new ApiError(403, 'NO_AUTORIZADO');
      if (body.forzar_bloqueo !== undefined && !labScope(auth, 'produccion.supervisar')) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    execute: async ({client: c, auth, key, params, body}) => {
      const tablero = (await currentSettings(c, config, 'produccion.tablero'))?.payload;
      if (tablero && tablero.permitir_devolucion === false && !labScope(auth, 'produccion.supervisar')) fail(409, 'DEVOLUCION_DESHABILITADA', 'la configuración del tablero no permite devoluciones');
      // AUD-05: los envíos de la unidad antes que la unidad (orden de bloqueo de Logística); regresarUnidad decide con ellos bloqueados.
      // AUD-104: de un envío abierto la unidad sale con la causa del regreso. CX-04 (David, 2026-11-30): desde el tablero, toda unidad
      // (en cualquier estado) solo la regresa quien tiene produccion.supervisar (regresarUnidad).
      const enviosBloqueados = await bloquearEnviosDe(c, config, {unitIds: [params.id]});
      const unit = await unidadParaActualizar(c, config, params.id, body.expected_revision);
      const r = await regresarUnidad(c, config, {unit, auth, operation: key, toNode: body.to_node, tipo: body.tipo, causa: body.causa, nota: body.nota,
        enviosBloqueados, forzar: body.forzar_bloqueo});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'produccion', entity: 'unidad', entityId: params.id, action: 'unidad_regresada',
        data: {from: r.from.station_code, to: r.to.station_code, tipo: body.tipo, causa: body.causa, shipments: r.shipments.map(x => x.shipment)}});
      return {status: 200, result: await receiptOf(c, config, params.id, key, {rework_code: r.rework?.code ?? null, shipments: r.shipments})};
    },
  });

  command('/api/v1/produccion/unidades/:id/inicio', {
    name: 'iniciarUnidad', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: unitReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const unit = await unidadParaActualizar(c, config, params.id, body.expected_revision);
      await iniciarUnidad(c, config, {unit, auth, operation: key});
      return {status: 200, result: await receiptOf(c, config, params.id, key)};
    },
  });

  // Espera (194): la UP se queda donde está, con motivo, hasta que alguien la libere. Mientras espera no avanza, no regresa, no
  // se inicia, no se inspecciona ni se entrega; el escáner de estación la rechaza.
  command('/api/v1/produccion/unidades/:id/espera', {
    name: 'ponerUnidadEnEspera', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, motivo: shortText(500)}),
    receipt: unitReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const unit = await unidadParaActualizar(c, config, params.id, body.expected_revision, {allowHold: true});
      await ponerEnEspera(c, config, {unit, auth, operation: key, motivo: body.motivo});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'produccion', entity: 'unidad', entityId: params.id, action: 'unidad_en_espera',
        data: {station: unit.station_code, motivo: body.motivo}});
      return {status: 200, result: await receiptOf(c, config, params.id, key)};
    },
  });

  command('/api/v1/produccion/unidades/:id/liberar-espera', {
    name: 'liberarEsperaUnidad', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, nota: optionalText(2000)}),
    receipt: unitReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const unit = await unidadParaActualizar(c, config, params.id, body.expected_revision, {allowHold: true});
      await liberarEspera(c, config, {unit, auth, operation: key, nota: body.nota ?? null});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'produccion', entity: 'unidad', entityId: params.id, action: 'espera_liberada',
        data: {station: unit.station_code, motivo: unit.hold_reason}});
      return {status: 200, result: await receiptOf(c, config, params.id, key)};
    },
  });
}
