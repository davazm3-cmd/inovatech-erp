// Lista de unidades del consumo por UP (P7, opción A, sprint 4a). Dos formas con el mismo resultado fila a fila:
//  · `porConjuntos:false` (la anterior): por cada UP, dos subconsultas escalares correlacionadas (retrabajos y estado de
//    materiales), y dentro del estado una consulta a la vista de demanda pendiente por UP.
//  · `porConjuntos:true` (la vigente): el estado de materiales se calcula una vez por trabajo distinto del conjunto
//    filtrado, con la demanda pendiente, la custodia sin resolver y las reservas agregadas por conjuntos, y los
//    retrabajos agregados una vez. Misma semántica que `estadoMaterialesSql` (dominio/inventarios.js):
//      demanda pendiente → 'demanda-pendiente'; sin reservas vigentes → 'sin-demanda'; alguna faltante → 'incompleto';
//      no todas surtidas → 'reservado'; todas satisfechas (bool_and ignora nulos) y sin custodia sin resolver →
//      'consumido'; si no → 'surtido'. Como la custodia sin resolver es del trabajo, `bool_and(sat AND NOT cust)` es
//      `bool_and(sat) AND NOT cust` (incluidos los nulos: NULL AND FALSE es FALSE).
// La paridad fila a fila se comprueba en el clon anual (dev/erp/volumen/explicar-consumo.mjs) y en las pruebas.
import {isoText} from '../comun.js';
import {estadoMaterialesSql,RESERVA_SATISFECHA_SQL} from './inventarios.js';
import {inicioVentanaSql} from './unidades-elegibles.js';

// La ventana de terminadas es de días completos del laboratorio, como la de Producción (unidades-elegibles.js).
const DESDE=`FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
      JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      WHERE pu.laboratory_id=$1 AND ($2='todas' OR pu.status IN ('en_flujo','lista') OR ($3::int>0 AND coalesce(pu.delivered_at,pu.cancelled_at)>=${inicioVentanaSql('$3','$5')}))
        AND ($4::text IS NULL OR pu.code ILIKE $4 OR oa.folio ILIKE $4 OR cv.display_name ILIKE $4)`;
// Lectura incremental (dominio/consumo-incremental.js): solo las UP dadas ($6) y el número de UP para ordenar la base.
const POR_IDS=' AND pu.id=ANY($6::uuid[])';

// Parámetros: [$1 laboratorio, $2 'activas'|'todas', $3 días de entregadas, $4 patrón ILIKE o null, $5 zona del laboratorio; $6 UP con `porIds`].
// `numero` agrega `__unit_number` (orden de la lista) para la lectura incremental, que lo quita antes de publicar.
export function unidadesConsumoSql({proyeccionD20=false,porConjuntos=true,porIds=false,numero=false}={}) {
  if((porIds||numero)&&!porConjuntos)throw new Error('La lectura incremental usa la forma por conjuntos');
  if(!porConjuntos)return `SELECT pu.id,pu.code,pu.order_id,oa.folio,pu.work_id,cv.display_name AS work_name,ci.category,pu.status,pu.quality_status,
        s.id AS station_id,s.code AS station_code,s.label AS station_label,${isoText('pu.delivered_at')} AS delivered_at,
        (SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id)::int AS reworks,
        ${estadoMaterialesSql('pu', 'sr.work_id=pu.work_id', {proyeccionD20})} AS materials_status
      ${DESDE}
      ORDER BY pu.unit_number`;
  const satisfecha=proyeccionD20 ? `(SELECT ml.pending=0 FROM health_material_facts ml
        WHERE ml.laboratory_id=sr.laboratory_id AND ml.work_id=sr.work_id AND ml.sku_id=sr.sku_id)` : RESERVA_SATISFECHA_SQL;
  return `WITH pus AS MATERIALIZED (SELECT pu.id,pu.code,pu.order_id,oa.folio,pu.work_id,cv.display_name AS work_name,ci.category,pu.status,
        pu.quality_status,s.id AS station_id,s.code AS station_code,s.label AS station_label,pu.delivered_at,pu.unit_number
      ${DESDE}${porIds?POR_IDS:''}),
    trab AS MATERIALIZED (SELECT DISTINCT work_id FROM pus),
    pend AS MATERIALIZED (SELECT DISTINCT pd.work_id FROM inventory_pending_demand pd
      WHERE pd.laboratory_id=$1 AND pd.work_id IN (SELECT work_id FROM trab)),
    cust AS MATERIALIZED (SELECT DISTINCT k.work_id FROM inventory_delivery_custody k
      WHERE k.laboratory_id=$1 AND k.work_id IN (SELECT work_id FROM trab) AND k.pending+k.in_return+k.rejected>0),
    res AS MATERIALIZED (SELECT sr.work_id,count(*) AS n,bool_or(sr.status='faltante') AS faltante,bool_and(sr.status='surtida') AS surtidas,
        bool_and(${satisfecha}) AS satisfechas
      FROM stock_reservations sr WHERE sr.laboratory_id=$1 AND sr.status<>'cancelada' AND sr.work_id IN (SELECT work_id FROM trab)
      GROUP BY sr.work_id),
    mat AS (SELECT t.work_id,CASE WHEN p.work_id IS NOT NULL THEN 'demanda-pendiente'
        WHEN coalesce(r.n,0)=0 THEN 'sin-demanda' WHEN r.faltante THEN 'incompleto'
        WHEN NOT r.surtidas THEN 'reservado'
        WHEN (r.satisfechas AND k.work_id IS NULL) THEN 'consumido' ELSE 'surtido' END AS materials_status
      FROM trab t LEFT JOIN pend p ON p.work_id=t.work_id LEFT JOIN cust k ON k.work_id=t.work_id LEFT JOIN res r ON r.work_id=t.work_id),
    rw AS (SELECT r.unit_id,count(*)::int AS reworks FROM reworks r WHERE r.laboratory_id=$1 AND r.unit_id IN (SELECT id FROM pus) GROUP BY r.unit_id)
    SELECT pus.id,pus.code,pus.order_id,pus.folio,pus.work_id,pus.work_name,pus.category,pus.status,pus.quality_status,
      pus.station_id,pus.station_code,pus.station_label,${isoText('pus.delivered_at')} AS delivered_at,
      coalesce(rw.reworks,0)::int AS reworks,mat.materials_status${numero?',pus.unit_number AS __unit_number':''}
    FROM pus LEFT JOIN rw ON rw.unit_id=pus.id JOIN mat ON mat.work_id=pus.work_id
    ORDER BY pus.unit_number`;
}
