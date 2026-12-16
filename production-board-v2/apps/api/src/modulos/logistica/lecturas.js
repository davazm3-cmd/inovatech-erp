import {z} from 'zod';
import {ApiError} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {isoDate, isoText, requireAny} from '../../comun.js';
import {enviarCsv} from '../inventarios/exportaciones.js';
import {LEER, MENSAJERO, CAJA_LEER, FINANZAS, OPERAR, CAJA, CONFIGURAR, SUPERVISAR, SALDO_ESPERADO, puede, idParam, ajusteOpcional, hoy, cargarEnvios, preparacion, etapaEnvio,
  siguienteAccion, custodioDe, sinSalir, resguardoDe, bultosPorLlevar, EVIDENCIA_SIN_USAR_SQL} from './base.js';
import {leerCalendarioPlazos} from '../../dominio/captura-fechas.js';
import {resguardoVencido, horasHabiles, avisoResguardoActivo, UMBRAL_RESGUARDO_HORAS} from './horas-habiles.js';
import {fechaDiaTexto} from '../../../../../shared/fechas-texto.js';

// Lecturas del módulo Logística. Todas con alcance laboratorio (logistica.leer); la caja exige logistica.caja o
// finanzas.leer. Nada se calcula con datos simulados: etapas, preparación, custodia y alertas salen de hechos persistidos.
const PRIORIDAD = {alta: 2, normal: 1};
const ESCENARIO = ['liberar', 'consolidar', 'empacar', 'ubicar', 'rutear', 'entregar', 'resolver'];
const ESTADOS_ENVIO = ['abierta', 'resguardo', 'en_ruta', 'entregada', 'cancelada'];

// UP de producción con su orden, cliente y trabajo (para Centro, Flujo y candidatos a consolidar).
const UP_SQL = `SELECT pu.id AS unit_id,pu.code AS unit_code,pu.status AS unit_status,pu.quality_status,pu.order_id,oa.folio,oa.priority,
  oa.committed_due_date::text AS committed_due_date,st.code AS station_code,st.label AS station_label,st.kind AS station_kind,
  ${isoText('pu.entered_at')} AS entered_at,cv.display_name AS work_name,o.customer_id,cu.display_name AS customer_name,cu.kind AS customer_kind,
  cp.zone_code,coalesce(si.code,csi.code) AS site_code,coalesce(si.display_name,csi.display_name) AS site_name,
  EXISTS(SELECT 1 FROM logistics_shipment_units su WHERE su.laboratory_id=pu.laboratory_id AND su.unit_id=pu.id AND su.removed_at IS NULL) AS consolidated
 FROM production_units pu
 JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
 JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
 JOIN stations st ON (st.laboratory_id,st.id)=(pu.laboratory_id,pu.station_id)
 JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
 JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
 JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
 LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
 LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(o.laboratory_id,o.customer_id)
 LEFT JOIN sites si ON (si.laboratory_id,si.id)=(oa.laboratory_id,oa.site_id)
 LEFT JOIN sites csi ON (csi.laboratory_id,csi.id)=(cp.laboratory_id,cp.site_id)`;

// Fecha y hora legibles en la zona del laboratorio (los instantes viajan en UTC; los textos se muestran en hora local).
const local = (iso, tz) => {
  if (!iso) return '';
  const [dia, hora] = new Intl.DateTimeFormat('sv-SE', {timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'})
    .format(new Date(iso)).split(' ');
  return `${fechaDiaTexto(dia)}, ${hora}`;
};

function maxPrioridad(list) {
  return list.reduce((acc, p) => (PRIORIDAD[p] > PRIORIDAD[acc] ? p : acc), 'normal');
}
function minFecha(list) {
  return list.filter(Boolean).sort()[0] ?? null;
}

// Tarjetas del Centro: UP en Calidad (por liberar) y UP listas sin envío (por consolidar), agrupadas por orden; después,
// un envío por tarjeta con su etapa derivada. `today` decide si el compromiso ya venció.
export async function datosCentro(c, config) {
  const today = await hoy(c, config);
  const ups = (await c.query(`${UP_SQL} WHERE pu.laboratory_id=$1 AND ((pu.status='en_flujo' AND st.kind='calidad') OR pu.status='lista') ORDER BY pu.unit_number`,
    [config.labId])).rows;
  const cards = [];
  const porOrden = new Map();
  for (const u of ups) {
    const etapa = u.unit_status === 'lista' ? (u.consolidated ? null : 'consolidar') : 'liberar';
    if (!etapa) continue;
    const key = `${u.order_id}:${etapa}`;
    if (!porOrden.has(key)) porOrden.set(key, {etapa, units: []});
    porOrden.get(key).units.push(u);
  }
  for (const [key, g] of porOrden) {
    const u0 = g.units[0];
    const rechazada = g.units.some(u => u.quality_status === 'rechazada');
    cards.push({id: `orden:${key}`, kind: 'orden', shipment_id: null, order_ids: [u0.order_id], folio: u0.folio, folios: [u0.folio],
      concepto: [...new Set(g.units.map(u => u.work_name))].join(' + '), destino: u0.customer_name ?? 'Sin cliente responsable',
      customer_id: u0.customer_id, sede: u0.site_name, zona: u0.zone_code, ventana: null, bultos: 0,
      custodio: g.etapa === 'liberar' ? 'Producción · estación Calidad' : 'Producción · estación Entrega',
      ubicacion: g.etapa === 'liberar' ? 'Calidad' : 'Entrega (sin consolidar)', etapa: g.etapa, prioridad: u0.priority,
      liberacion_tecnica: g.etapa === 'consolidar', readiness_logistica: false,
      readiness: {liberacion_tecnica: g.etapa === 'consolidar', empacado: false, ubicado: false, ventana: false, incidencias_abiertas: 0},
      bloqueo: rechazada ? 'Rechazada en inspección: retrabajo pendiente en Producción' : (!u0.customer_id ? 'Orden sin cliente responsable (contrato v1)' : null),
      siguiente_accion: g.etapa === 'liberar' ? 'Esperar la liberación de Calidad (no se libera desde Logística)' : 'Consolidar en un envío',
      committed_due_date: u0.committed_due_date, atrasada: Boolean(u0.committed_due_date && u0.committed_due_date < today),
      units: g.units.map(u => ({unit_id: u.unit_id, unit_code: u.unit_code, work_name: u.work_name, station_label: u.station_label, unit_status: u.unit_status}))});
  }
  const envios = await cargarEnvios(c, config, "s.status IN ('abierta','resguardo','en_ruta')");
  for (const s of envios) {
    const etapa = etapaEnvio(s);
    const prep = preparacion(s);
    const folios = [...new Set(s.units.map(u => u.folio))];
    const due = minFecha(s.units.map(u => u.committed_due_date));
    const celdas = [...new Set(s.packages.map(p => p.cell_code).filter(Boolean))];
    cards.push({id: `envio:${s.id}`, kind: 'envio', shipment_id: s.id, shipment_code: s.code, order_ids: [...new Set(s.units.map(u => u.order_id))],
      folio: folios[0] ?? s.code, folios, concepto: [...new Set(s.units.map(u => u.work_name))].join(' + ') || 'Sin partidas',
      destino: s.destination_name, customer_id: s.customer_id, sede: s.site_name, zona: s.zone_code,
      ventana: s.window_start ? {date: s.window_date, start: s.window_start, end: s.window_end} : null,
      bultos: s.packages.length, custodio: custodioDe(s),
      ubicacion: s.status === 'en_ruta' ? `Ruta ${s.route_code}` : celdas.length ? `Celda ${celdas.join(', ')}` : s.route_code ? `Asignado a ${s.route_code}` : null,
      etapa, prioridad: maxPrioridad(s.units.map(u => u.priority)),
      liberacion_tecnica: prep.liberacion_tecnica, readiness_logistica: prep.empacado && prep.ubicado && prep.ventana, readiness: prep,
      bloqueo: s.incidents.length ? `${s.incidents[0].code} · ${s.incidents[0].type_label ?? s.incidents[0].type_code}: ${s.incidents[0].description}`
        : prep.unidades_no_liberadas.length ? `${prep.unidades_no_liberadas.join(', ')} ya no está liberada (regresó en Producción)`
          : prep.entregadas_por_otro_canal.length ? `${prep.entregadas_por_otro_canal.join(', ')} ya se entregó desde el tablero de Órdenes` : null,
      siguiente_accion: siguienteAccion(s, etapa), committed_due_date: due, atrasada: Boolean(due && due < today),
      route: s.route_id ? {id: s.route_id, code: s.route_code, status: s.route_status, courier: s.courier_name} : null, status: s.status, revision: s.revision, resguardo: resguardoDe(s),
      units: s.units.map(u => ({unit_id: u.unit_id, unit_code: u.unit_code, work_name: u.work_name, station_label: u.station_label, unit_status: u.unit_status, folio: u.folio}))});
  }
  cards.sort((a, b) => ESCENARIO.indexOf(a.etapa) - ESCENARIO.indexOf(b.etapa) || (PRIORIDAD[b.prioridad] - PRIORIDAD[a.prioridad])
    || String(a.committed_due_date ?? '9999').localeCompare(String(b.committed_due_date ?? '9999')));
  return {today, cards};
}

// Estado del aviso de Resguardo (DV-1201-09 y DV-1201-10): el umbral vigente (48 horas de fábrica) y el calendario del laboratorio con su
// horario. `activo` es falso, y el aviso no se manda, mientras falte el calendario vigente o su horario.
export async function estadoAvisoResguardo(c, config, today) {
  const ajuste = await ajusteOpcional(c, config, 'logistica.resguardo');
  const umbral = ajuste?.umbral_horas ?? UMBRAL_RESGUARDO_HORAS;
  const calendario = await leerCalendarioPlazos(c, config, today);
  const activo = avisoResguardoActivo(calendario);
  return {activo, umbral, calendario, motivo: activo ? null : 'El aviso de Resguardo está apagado: falta capturar el calendario del laboratorio en Configuración'};
}

// Alertas vigentes calculadas con hechos persistidos y umbrales de `logistica.alertas`. `notificables` son las que la
// evaluación convierte en aviso (notify) una vez por día y entidad.
export async function calcularAlertas(c, config, auth, opciones = {}) {
  const cfg = await ajusteOpcional(c, config, 'logistica.alertas');
  const today = await hoy(c, config);
  const verCaja = puede(auth, CAJA_LEER);
  const out = [];
  const add = a => out.push(a);
  const atrasadas = (await c.query(`SELECT oa.order_id,oa.folio,oa.committed_due_date::text AS due,cu.display_name AS customer,
      array_agg(pu.code ORDER BY pu.unit_number) AS units
    FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
    JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
    WHERE pu.laboratory_id=$1 AND pu.status='lista' AND oa.committed_due_date<$2::date
    GROUP BY oa.order_id,oa.folio,oa.committed_due_date,cu.display_name ORDER BY oa.committed_due_date`, [config.labId, today])).rows;
  for (const r of atrasadas) add({id: `atraso:${r.order_id}`, kind: 'logistica.entrega_atrasada', severidad: 'critica', notificable: true,
    titulo: `${r.folio} · entrega atrasada`, detalle: `Compromiso ${fechaDiaTexto(r.due)} vencido · ${r.customer ?? 'sin cliente'} · ${r.units.join(', ')} lista(s) sin entregar`,
    accion: {label: 'Ver en el Centro', tab: 'centro'}, entity: 'orden', entity_id: r.order_id});
  const regresadas = (await c.query(`SELECT s.id,s.code,array_agg(pu.code ORDER BY pu.unit_number) FILTER (WHERE pu.status='en_flujo') AS regresadas,
      array_agg(pu.code ORDER BY pu.unit_number) FILTER (WHERE pu.status='entregada') AS entregadas FROM logistics_shipments s
    JOIN logistics_shipment_units su ON (su.laboratory_id,su.shipment_id)=(s.laboratory_id,s.id) AND su.removed_at IS NULL
    JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
    LEFT JOIN logistics_packages pk ON (pk.laboratory_id,pk.id)=(su.laboratory_id,su.package_id)
    WHERE s.laboratory_id=$1 AND s.status IN ('abierta','resguardo','en_ruta')
      AND (pu.status='en_flujo' OR (pu.status='entregada' AND pk.status IS DISTINCT FROM 'entregado')) GROUP BY s.id,s.code`, [config.labId])).rows;
  for (const r of regresadas) add({id: `no_liberada:${r.id}`, kind: 'logistica.partida_no_liberada', severidad: 'critica', notificable: false,
    titulo: `${r.code} · partida que no puede salir`,
    detalle: [r.regresadas && `${r.regresadas.join(', ')} regresó en Producción`, r.entregadas && `${r.entregadas.join(', ')} ya se entregó desde el tablero de Órdenes`]
      .filter(Boolean).join(' · ') + ': retírala del envío o espera su liberación',
    accion: {label: 'Abrir consolidador', tab: 'consolidador'}, entity: 'envio', entity_id: r.id});
  const incidencias = (await c.query(`SELECT i.id,i.code,i.stage,i.type_code,coalesce(tc.label,i.type_code) AS type_label,i.description,
      coalesce(s.code,p.code) AS ref FROM logistics_incidents i
    LEFT JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(i.laboratory_id,i.shipment_id) LEFT JOIN logistics_pickups p ON (p.laboratory_id,p.id)=(i.laboratory_id,i.pickup_id)
    LEFT JOIN tech_catalog_items tc ON (tc.laboratory_id,tc.catalog_key,tc.code)=(i.laboratory_id,'incidencias_logistica',i.type_code)
    WHERE i.laboratory_id=$1 AND i.status='abierta' ORDER BY i.created_at`, [config.labId])).rows;
  for (const r of incidencias) add({id: `incidencia:${r.id}`, kind: 'logistica.incidencia', severidad: r.stage === 'entrega' ? 'critica' : 'advertencia', notificable: false,
    titulo: `${r.code} · ${r.type_label} (${r.ref})`, detalle: r.description,
    accion: {label: r.stage === 'entrega' ? 'Resolver en Mensajero' : r.stage === 'recoleccion' ? 'Ver recolección' : 'Resolver en Consolidador',
      tab: r.stage === 'entrega' ? 'mensajero' : r.stage === 'recoleccion' ? 'recepcion' : 'consolidador'}, entity: 'incidencia', entity_id: r.id});
  // PEND-12-001 / LOG-07 (laboratorio, 2026-11-19; DV-1201-07, DV-1201-09 y DV-1201-10, David, 2026-12-01): el envío que regresó sin entregar y lleva
  // más horas hábiles que el umbral (48 de fábrica, ajustable en Configuración) en «resguardo». Las horas son las del horario del calendario del
  // laboratorio, en días laborables y no feriados. Lo reciben Logística (logistica.operar) y la jefa de producción (produccion.supervisar). Sin
  // calendario vigente o sin su horario el aviso está apagado y no se manda.
  const verOperar = puede(auth, OPERAR), verProduccion = puede(auth, SUPERVISAR);
  if (verOperar || verProduccion) {
    const resguardo = await estadoAvisoResguardo(c, config, today);
    const enResguardo = !resguardo.activo ? [] : (await c.query(`SELECT s.id,s.code,s.destination_name,s.return_attempts,s.resguardo_reason,${isoText('s.resguardo_since')} AS since,clock_timestamp() AS ahora
      FROM logistics_shipments s WHERE s.laboratory_id=$1 AND s.status='resguardo' ORDER BY s.resguardo_since`, [config.labId])).rows;
    for (const r of enResguardo) {
      if (!resguardoVencido(r.since, r.ahora, config.laboratoryTimezone, resguardo.calendario, resguardo.umbral)) continue;
      const comun = {severidad: 'advertencia',
        titulo: `${r.code} lleva más de ${resguardo.umbral} horas hábiles en resguardo`,
        accion: {label: 'Ver en el Centro', tab: 'centro'}, entity: 'envio', entity_id: r.id};
      // La jefa de producción recibe solo el código, las horas y los intentos: sin la clínica ni el motivo libre (revisión de seguridad, ronda 1).
      const horas = Math.round(horasHabiles(r.since, r.ahora, config.laboratoryTimezone, resguardo.calendario) * 10) / 10;
      const detalleProduccion = `${r.code} · ${horas} horas hábiles en resguardo · ${r.return_attempts} intento(s) sin entregar`;
      const detalleLogistica = `${r.destination_name} · ${r.resguardo_reason} · ${r.return_attempts} intento(s) sin entregar · en resguardo desde ${local(r.since, config.laboratoryTimezone)}`;
      if (verOperar) add({...comun, detalle: detalleLogistica, id: `resguardo:${r.id}`, kind: 'logistica.resguardo_48h', notificable: true, audiencia: 'logistica.operar'});
      // En el panel, quien ya ve el aviso de Logística no lo ve repetido; en la evaluación (`evaluacion`) salen los dos tipos.
      if (verProduccion && (opciones.evaluacion || !verOperar)) add({...comun, detalle: detalleProduccion, id: `resguardo_produccion:${r.id}`, kind: 'logistica.resguardo_48h_produccion', notificable: true, audiencia: 'produccion.supervisar'});
    }
  }
  if (cfg) {
    const sinUbicar = (await c.query(`SELECT p.id,p.code,s.code AS shipment,s.destination_name,${isoText('le.at')} AS since FROM logistics_packages p
      JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(p.laboratory_id,p.shipment_id)
      JOIN LATERAL (SELECT e.at FROM logistics_custody_events e WHERE e.laboratory_id=p.laboratory_id AND e.package_id=p.id ORDER BY e.seq DESC LIMIT 1) le ON true
      WHERE p.laboratory_id=$1 AND p.status='sellado' AND p.cell_id IS NULL AND s.status IN ('abierta','resguardo')
        AND le.at<clock_timestamp()-make_interval(mins=>round($2::numeric*60)::int) ORDER BY le.at`, [config.labId, cfg.horas_bulto_sin_ubicar])).rows;
    for (const r of sinUbicar) add({id: `sin_ubicar:${r.id}`, kind: 'logistica.bulto_sin_custodio', severidad: 'advertencia', notificable: true,
      titulo: `${r.code} sellado sin ubicar`, detalle: `${r.shipment} · ${r.destination_name}: sin custodio formal en el almacén de salida desde ${local(r.since, config.laboratoryTimezone)}`,
      accion: {label: 'Ubicar en almacén', tab: 'almacen'}, entity: 'bulto', entity_id: r.id});
    const enRuta = (await c.query(`SELECT p.id,p.code,s.code AS shipment,d.code AS dispatch,sm.display_name AS courier,${isoText('d.loaded_at')} AS since
      FROM logistics_packages p JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(p.laboratory_id,p.shipment_id)
      JOIN logistics_dispatches d ON (d.laboratory_id,d.shipment_id)=(s.laboratory_id,s.id) AND d.delivered_count+d.returned_count<d.packages_count
      JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(d.laboratory_id,d.courier_staff_id)
      WHERE p.laboratory_id=$1 AND p.status='en_ruta' AND d.loaded_at<clock_timestamp()-make_interval(mins=>round($2::numeric*60)::int)`,
      [config.labId, cfg.horas_en_ruta_sin_acuse])).rows;
    for (const r of enRuta) add({id: `en_ruta:${r.id}`, kind: 'logistica.bulto_sin_acuse', severidad: 'advertencia', notificable: true,
      titulo: `${r.code} en ruta sin acuse`, detalle: `${r.shipment} · ${r.dispatch} con ${r.courier} desde ${local(r.since, config.laboratoryTimezone)}`,
      accion: {label: 'Ver acuses', tab: 'recepcion'}, entity: 'bulto', entity_id: r.id});
    if (verCaja) {
      const efectivo = (await c.query(`SELECT x.id,x.folio,x.amount::text AS amount,sm.display_name AS courier,${isoText('x.collected_at')} AS since
        FROM logistics_cash_custody x JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(x.laboratory_id,x.courier_staff_id)
        WHERE x.laboratory_id=$1 AND x.status='en_custodia' AND x.collected_at<clock_timestamp()-make_interval(mins=>round($2::numeric*60)::int)
        ORDER BY x.collected_at`, [config.labId, cfg.horas_efectivo_en_custodia])).rows;
      for (const r of efectivo) add({id: `efectivo:${r.id}`, kind: 'logistica.efectivo_sin_entregar', severidad: 'advertencia', notificable: true, audiencia: 'logistica.caja',
        titulo: `${r.folio} · efectivo sin entregar a Finanzas`, detalle: `$${r.amount} con ${r.courier} desde ${local(r.since, config.laboratoryTimezone)}`,
        accion: {label: 'Ir a Caja', tab: 'caja'}, entity: 'efectivo', entity_id: r.id});
    }
    const sinVincular = (await c.query(`SELECT p.id,p.code,p.origin_name,p.received_cases,${isoText('p.received_at')} AS since FROM logistics_pickups p
      WHERE p.laboratory_id=$1 AND p.status='recibida' AND p.received_at<clock_timestamp()-make_interval(days=>$2::int)
        AND NOT EXISTS(SELECT 1 FROM logistics_pickup_orders po WHERE po.laboratory_id=p.laboratory_id AND po.pickup_id=p.id AND po.unlinked_at IS NULL)`,
      [config.labId, cfg.dias_recoleccion_sin_vincular])).rows;
    for (const r of sinVincular) add({id: `sin_vincular:${r.id}`, kind: 'logistica.recoleccion_sin_vincular', severidad: 'info', notificable: true,
      titulo: `${r.code} recibida sin orden vinculada`, detalle: `${r.origin_name} · ${r.received_cases} caso(s) recibidos el ${local(r.since, config.laboratoryTimezone)}; vincule la orden capturada en Órdenes`,
      accion: {label: 'Vincular en Recepción', tab: 'recepcion'}, entity: 'recoleccion', entity_id: r.id});
  } else {
    add({id: 'configuracion', kind: 'logistica.configuracion', severidad: 'info', notificable: false, titulo: 'Umbrales de alertas sin configurar',
      detalle: 'Configura logistica.alertas para evaluar bultos sin ubicar, bultos en ruta sin acuse, efectivo en custodia y recolecciones sin vincular.',
      accion: null, entity: null, entity_id: null});
  }
  if (verCaja) {
    const diferencias = (await c.query(`SELECT x.id,x.folio,(x.counted_amount-x.amount)::text AS diff,x.difference_reason FROM logistics_cash_custody x
      WHERE x.laboratory_id=$1 AND x.status='diferencia'`, [config.labId])).rows;
    for (const r of diferencias) add({id: `diferencia:${r.id}`, kind: 'logistica.caja_diferencia', severidad: 'advertencia', notificable: false,
      titulo: `${r.folio} · diferencia de caja`, detalle: `Diferencia ${r.diff} · ${r.difference_reason}`, accion: {label: 'Ir a Caja', tab: 'caja'},
      entity: 'efectivo', entity_id: r.id});
  }
  const bloqueadas = (await c.query("SELECT id,code,block_reason FROM logistics_cells WHERE laboratory_id=$1 AND blocked AND active ORDER BY code", [config.labId])).rows;
  for (const r of bloqueadas) add({id: `celda:${r.id}`, kind: 'logistica.celda_bloqueada', severidad: 'info', notificable: false, titulo: `Celda ${r.code} bloqueada`,
    detalle: r.block_reason, accion: {label: 'Ver almacén', tab: 'almacen'}, entity: 'celda', entity_id: r.id});
  const envios = await cargarEnvios(c, config, "s.status IN ('abierta','resguardo')");
  for (const s of envios.filter(e => etapaEnvio(e) === 'rutear')) add({id: `sin_ruta:${s.id}`, kind: 'logistica.envio_sin_ruta', severidad: 'info', notificable: false,
    titulo: `${s.code} listo sin ruta`, detalle: `${s.destination_name} · ${s.packages.length} bulto(s) ${s.window_start ? `· ventana ${fechaDiaTexto(s.window_date)} ${s.window_start}–${s.window_end}` : '· ventana sin confirmar'}`,
    accion: {label: 'Asignar en Despacho', tab: 'despacho'}, entity: 'envio', entity_id: s.id});
  const orden = {critica: 0, advertencia: 1, info: 2};
  out.sort((a, b) => orden[a.severidad] - orden[b.severidad]);
  return {today, configurado: Boolean(cfg), alertas: out};
}

export function registrarLecturas({read, config}) {
  read('/api/v1/logistica/opciones', LEER, async (c, req, auth) => {
    const couriers = (await c.query(`SELECT sm.id,sm.employee_code AS code,sm.display_name AS name,sm.user_id,si.code AS site_code FROM staff_members sm
      LEFT JOIN sites si ON (si.laboratory_id,si.id)=(sm.laboratory_id,sm.site_id)
      WHERE sm.laboratory_id=$1 AND sm.active AND 'mensajero'=ANY(sm.operational_roles) ORDER BY sm.display_name`, [config.labId])).rows;
    // ESC-C4: el color y los días de reparto de cada zona (attributes de zonas-fabrica.js) para la etiqueta del bulto.
    const zones = (await c.query(`SELECT code,label,attributes->>'color' AS color,
      CASE WHEN jsonb_typeof(attributes->'dias')='array' THEN attributes->'dias' ELSE '[]'::jsonb END AS dias
      FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='zonas' AND active ORDER BY ordinal,code`, [config.labId])).rows;
    const incident_types = (await c.query("SELECT code,label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='incidencias_logistica' AND active ORDER BY ordinal,code", [config.labId])).rows;
    const sites = (await c.query('SELECT id,code,display_name AS name FROM sites WHERE laboratory_id=$1 AND active ORDER BY code', [config.labId])).rows;
    const customers = (await c.query(`SELECT cu.id,cu.display_name AS name,cu.kind,cp.code,cp.status,cp.address,cp.zone_code,cp.site_id,cp.schedule
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.active ORDER BY cu.display_name`, [config.labId])).rows;
    const settings = {};
    for (const scope of ['logistica.empaque', 'logistica.despacho', 'logistica.entrega', 'logistica.alertas', 'logistica.transito']) settings[scope] = await ajusteOpcional(c, config, scope);
    const me = (await c.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND user_id=$2 AND active AND 'mensajero'=ANY(operational_roles)", [config.labId, auth.user_id])).rows[0];
    return {today: await hoy(c, config), timezone: config.laboratoryTimezone, couriers, zones, incident_types, sites, customers, settings,
      my_courier_id: me?.id ?? null,
      permisos: {leer: true, operar: puede(auth, OPERAR), caja: puede(auth, CAJA), caja_leer: puede(auth, CAJA_LEER), configurar: puede(auth, CONFIGURAR),
        finanzas: puede(auth, FINANZAS)}};
  });

  // Conteos de las pestañas (y del resumen lateral).
  read('/api/v1/logistica/resumen', LEER, async (c, req, auth) => {
    const centro = await datosCentro(c, config);
    const today = centro.today;
    const r = (await c.query(`SELECT
      (SELECT count(*) FROM logistics_shipments WHERE laboratory_id=$1 AND status IN ('abierta','resguardo'))::int AS envios_abiertos,
      (SELECT count(*) FROM logistics_shipments WHERE laboratory_id=$1 AND status='en_ruta')::int AS en_transito,
      (SELECT count(*) FROM logistics_pickups p WHERE p.laboratory_id=$1 AND p.status='recibida'
        AND NOT EXISTS(SELECT 1 FROM logistics_pickup_orders po WHERE po.laboratory_id=p.laboratory_id AND po.pickup_id=p.id AND po.unlinked_at IS NULL))::int AS por_vincular,
      (SELECT count(*) FROM logistics_packages p JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(p.laboratory_id,p.shipment_id)
        WHERE p.laboratory_id=$1 AND p.status='abierto' AND s.status IN ('abierta','resguardo'))::int AS empaque_pendiente,
      (SELECT count(DISTINCT cell_id) FROM logistics_packages WHERE laboratory_id=$1 AND cell_id IS NOT NULL)::int AS celdas_ocupadas,
      (SELECT count(*) FROM logistics_shipments s JOIN logistics_routes r ON (r.laboratory_id,r.id)=(s.laboratory_id,s.route_id)
        WHERE s.laboratory_id=$1 AND s.status IN ('abierta','resguardo','en_ruta') AND r.status IN ('publicada','en_ruta') AND r.route_date<=$2::date)::int AS paradas_pendientes,
      (SELECT count(*) FROM logistics_dispatches WHERE laboratory_id=$1 AND closed_at IS NULL)::int AS acuses_abiertos,
      (SELECT count(*) FROM logistics_pickups WHERE laboratory_id=$1 AND status IN ('programada','en_ruta','recolectada'))::int AS recolecciones_pendientes,
      (SELECT count(*) FROM logistics_cash_custody WHERE laboratory_id=$1 AND status IN ('en_custodia','diferencia'))::int AS caja_pendiente,
      (SELECT coalesce(sum(amount),0)::text FROM logistics_cash_custody WHERE laboratory_id=$1 AND status='en_custodia') AS efectivo_en_custodia`,
      [config.labId, today])).rows[0];
    const alertas = await calcularAlertas(c, config, auth);
    const porEtapa = Object.fromEntries(ESCENARIO.map(e => [e, centro.cards.filter(x => x.etapa === e).length]));
    const verCaja = puede(auth, CAJA_LEER);
    return {today, centro: centro.cards.length, por_etapa: porEtapa, en_transito: r.en_transito, por_vincular: r.por_vincular,
      consolidador: r.envios_abiertos, empaque: r.empaque_pendiente,
      almacen: r.celdas_ocupadas, despacho: porEtapa.rutear, mensajero: r.paradas_pendientes, recepcion: r.acuses_abiertos + r.recolecciones_pendientes,
      acuses_abiertos: r.acuses_abiertos, recolecciones_pendientes: r.recolecciones_pendientes, custodia: centro.cards.filter(x => x.kind === 'envio').length,
      caja: verCaja ? r.caja_pendiente : null, efectivo_en_custodia: verCaja ? r.efectivo_en_custodia : null,
      alertas: alertas.alertas.filter(a => a.severidad === 'critica').length, alertas_total: alertas.alertas.length};
  });

  read('/api/v1/logistica/centro', LEER, async (c) => datosCentro(c, config));

  // Flujo y entregas: Entrada (UP en Escaneo/Recepción) → Recolección → Entrega → Seguimiento (despachos en curso).
  read('/api/v1/logistica/flujo', LEER, async (c, req) => {
    const q = parse(z.strictObject({fecha: isoDate.optional()}), req.query ?? {});
    const today = await hoy(c, config);
    const fecha = q.fecha ?? today;
    const entrada = (await c.query(`${UP_SQL} WHERE pu.laboratory_id=$1 AND pu.status='en_flujo' AND st.code IN ('escaneo','recepcion') ORDER BY pu.unit_number`,
      [config.labId])).rows.map(u => ({unit_id: u.unit_id, unit_code: u.unit_code, work_name: u.work_name, station_code: u.station_code, station_label: u.station_label,
      folio: u.folio, customer_name: u.customer_name, entered_at: u.entered_at, committed_due_date: u.committed_due_date,
      vencida: Boolean(u.committed_due_date && u.committed_due_date < today)}));
    const recolecciones = (await c.query(`SELECT p.id,p.code,p.origin_name,to_char(p.window_start,'HH24:MI') AS window_start,to_char(p.window_end,'HH24:MI') AS window_end,
      sm.display_name AS courier,p.expected_cases,p.collected_cases,p.received_cases,p.status FROM logistics_pickups p
      LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(p.laboratory_id,p.courier_staff_id)
      WHERE p.laboratory_id=$1 AND p.pickup_date=$2::date ORDER BY p.window_start NULLS LAST,p.code`, [config.labId, fecha])).rows;
    const listas = (await c.query("SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1 AND status='lista'", [config.labId])).rows[0].n;
    const entregadas = (await c.query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE d.source='logistica')::int AS logistica FROM order_delivery_units du
      JOIN order_deliveries d ON (d.laboratory_id,d.id)=(du.laboratory_id,du.delivery_id) WHERE du.laboratory_id=$1 AND (d.delivered_at AT TIME ZONE $2)::date=$3::date`,
      [config.labId, config.laboratoryTimezone, fecha])).rows[0];
    const transito = await ajusteOpcional(c, config, 'logistica.transito');
    const alertasCfg = await ajusteOpcional(c, config, 'logistica.alertas');
    // Seguimiento: despachos en curso (cargados) y envíos en rutas publicadas aún sin cargar («listo para salir»).
    const seg = (await c.query(`SELECT s.id AS shipment_id,s.code AS shipment_code,s.destination_name,s.zone_code,r.code AS route_code,sm.display_name AS courier,
      d.id AS dispatch_id,d.code AS dispatch_code,d.status AS dispatch_status,
      CASE WHEN d.id IS NOT NULL THEN ${isoText('d.loaded_at')}
           WHEN s.window_start IS NOT NULL THEN ${isoText("((s.window_date+s.window_start)::timestamp AT TIME ZONE $2)")} END AS salida,
      (SELECT min(oa.committed_due_date) FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
        WHERE su.laboratory_id=s.laboratory_id AND su.shipment_id=s.id AND su.removed_at IS NULL)::text AS due_date,
      (SELECT ${isoText("((min(oa.committed_due_date)+1)::timestamp AT TIME ZONE $2)")} FROM logistics_shipment_units su
        JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
        WHERE su.laboratory_id=s.laboratory_id AND su.shipment_id=s.id AND su.removed_at IS NULL) AS due_at,
      (SELECT json_agg(json_build_object('unit_code',pu.code,'folio',oa.folio,'work_name',cv.display_name) ORDER BY pu.unit_number)
        FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
        JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
        JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
        WHERE su.laboratory_id=s.laboratory_id AND su.shipment_id=s.id AND su.removed_at IS NULL) AS units
      FROM logistics_shipments s JOIN logistics_routes r ON (r.laboratory_id,r.id)=(s.laboratory_id,s.route_id)
      JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(r.laboratory_id,r.courier_staff_id)
      LEFT JOIN logistics_dispatches d ON (d.laboratory_id,d.shipment_id)=(s.laboratory_id,s.id) AND d.delivered_count+d.returned_count<d.packages_count
      WHERE s.laboratory_id=$1 AND ((s.status='en_ruta') OR (s.status IN ('abierta','resguardo') AND r.status IN ('publicada','en_ruta')))
      ORDER BY s.code`, [config.labId, config.laboratoryTimezone])).rows;
    const seguimiento = seg.map(x => {
      const minutos = transito ? (transito.minutos_por_zona?.[x.zone_code] ?? transito.minutos_por_defecto ?? null) : null;
      const eta = x.salida && minutos != null ? new Date(Date.parse(x.salida) + minutos * 60000).toISOString() : null;
      const bufferH = eta && x.due_at ? (Date.parse(x.due_at) - Date.parse(eta)) / 3600000 : null;
      const estado = !x.dispatch_id ? 'listo' : x.dispatch_status === 'incidencia' ? 'incidencia' : x.dispatch_status === 'parcial' ? 'parcial' : 'en_ruta';
      return {...x, estado, transito_min: minutos, eta, buffer_h: bufferH == null ? null : Math.round(bufferH * 10) / 10,
        impacto: bufferH == null ? null : alertasCfg ? bufferH < alertasCfg.horas_riesgo_entrega : null, vencida: Boolean(x.due_date && x.due_date < today)};
    }).sort((a, b) => (a.buffer_h ?? 1e9) - (b.buffer_h ?? 1e9));
    const conTransito = seguimiento.filter(s => s.transito_min != null);
    return {today, fecha, entrada, recolecciones, listas_para_entrega: listas, entregadas: entregadas, seguimiento,
      transito_configurado: Boolean(transito), riesgo_configurado: Boolean(alertasCfg), umbral_riesgo_horas: alertasCfg?.horas_riesgo_entrega ?? null,
      kpis: {en_entrada: entrada.length, recolecciones_pendientes: recolecciones.filter(r => !['recibida', 'cancelada'].includes(r.status)).length,
        casos_esperados: recolecciones.filter(r => !['recibida', 'cancelada'].includes(r.status)).reduce((a, r) => a + (r.expected_cases ?? 0), 0),
        en_ruta: seguimiento.filter(s => s.estado !== 'listo').length, con_seguimiento: seguimiento.length,
        transito_promedio_min: conTransito.length ? Math.round(conTransito.reduce((a, s) => a + s.transito_min, 0) / conTransito.length) : null,
        con_riesgo: seguimiento.filter(s => s.impacto).length}};
  });

  // Envíos (consolidaciones) con partidas, bultos, receta, incidencias; y UP listas sin consolidar (candidatos).
  read('/api/v1/logistica/envios', LEER, async (c, req) => {
    const q = parse(z.strictObject({estado: z.enum([...ESTADOS_ENVIO, 'activos']).optional().default('activos'),
      dias: z.coerce.number().int().min(0).max(365).optional().default(7)}), req.query ?? {});
    const where = q.estado === 'activos' ? "s.status IN ('abierta','resguardo','en_ruta') OR (s.status='entregada' AND s.delivered_at>clock_timestamp()-make_interval(days=>$2::int))"
      : 's.status=$2';
    const items = (await cargarEnvios(c, config, where, [q.estado === 'activos' ? q.dias : q.estado])).map(s => ({...s, etapa: etapaEnvio(s), preparacion: preparacion(s),
      custodio: custodioDe(s), siguiente_accion: siguienteAccion(s, etapaEnvio(s))}));
    const candidatos = (await c.query(`${UP_SQL} WHERE pu.laboratory_id=$1 AND pu.status='lista'
      AND NOT EXISTS(SELECT 1 FROM logistics_shipment_units su WHERE su.laboratory_id=pu.laboratory_id AND su.unit_id=pu.id AND su.removed_at IS NULL)
      ORDER BY cu.display_name,oa.folio,pu.unit_number`, [config.labId])).rows;
    const grupos = new Map();
    for (const u of candidatos) {
      const k = u.customer_id ?? 'sin-cliente';
      if (!grupos.has(k)) grupos.set(k, {customer_id: u.customer_id, customer_name: u.customer_name ?? 'Sin cliente responsable', zone_code: u.zone_code, site_name: u.site_name, units: []});
      grupos.get(k).units.push({unit_id: u.unit_id, unit_code: u.unit_code, order_id: u.order_id, folio: u.folio, priority: u.priority,
        committed_due_date: u.committed_due_date, work_name: u.work_name});
    }
    return {items, candidatos: [...grupos.values()]};
  });

  // Manifiesto del día por clínica: los envíos cuya salida cae en la fecha (zona del laboratorio). La salida es la carga al mensajero
  // (el laboratorio solo entrega por ruta propia). Se lee de las salidas: un envío devuelto salió ese día aunque ya no esté cargado.
  // Una fila por envío, con su última salida de la fecha. JSON por defecto; formato=csv descarga el mismo contenido.
  read('/api/v1/logistica/manifiesto', LEER, async (c, req, auth, reply) => {
    const q = parse(z.strictObject({fecha: isoDate.optional(), cliente: uuid.optional(), formato: z.enum(['json', 'csv']).optional().default('json')}), req.query ?? {});
    const fecha = q.fecha ?? await hoy(c, config);
    const salidas = new Map((await c.query(`SELECT DISTINCT ON (d.shipment_id) d.shipment_id,d.status,d.packages_count,${isoText('d.loaded_at')} AS loaded_at,${isoText('d.delivered_at')} AS delivered_at,d.received_by
      FROM logistics_dispatches d WHERE d.laboratory_id=$1 AND (d.loaded_at AT TIME ZONE $2)::date=$3::date ORDER BY d.shipment_id,d.dispatch_number DESC`,
    [config.labId, config.laboratoryTimezone, fecha])).rows.map(d => [d.shipment_id, d]));
    const envios = (await cargarEnvios(c, config, `s.id=ANY($2::uuid[])${q.cliente ? ' AND s.customer_id=$3' : ''}`, [[...salidas.keys()], ...(q.cliente ? [q.cliente] : [])]))
      .sort((a, b) => a.destination_name.localeCompare(b.destination_name, 'es') || a.code.localeCompare(b.code));
    const fmt = new Intl.DateTimeFormat('sv-SE', {timeZone: config.laboratoryTimezone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'});
    const local = ts => (ts ? fmt.format(new Date(ts)).slice(0, 16) : null);
    const METODO = {ruta: 'Ruta propia'};
    // Etiquetas del estado del envío en el CSV: las mismas palabras de la web (Consolidador/Despacho de Logística). El JSON conserva el código.
    const ESTADO_TEXTO = {en_ruta: 'En ruta', entregada: 'Entregado', devuelta: 'Devuelto', parcial: 'Entrega parcial', incidencia: 'Incidencia'};
    // Lo que pasó con ESA salida, no el estado actual del envío: uno devuelto hoy puede volver a salir mañana.
    const estadoSalida = d => ({entregado: 'entregada', devuelto: 'devuelta', parcial: 'parcial', incidencia: 'incidencia'}[d.status] ?? 'en_ruta');
    const items = envios.map(s => ({s, d: salidas.get(s.id)})).map(({s, d}) => ({customer_id: s.customer_id, clinica: s.destination_name, shipment_id: s.id, envio: s.code, destino: s.delivery_address,
      metodo: s.delivery_method, metodo_texto: METODO[s.delivery_method], bultos: d.packages_count, ordenes: [...new Set(s.units.map(u => u.folio))], unidades: s.units.map(u => u.unit_code), estado: estadoSalida(d),
      salida: local(d.loaded_at),
      entregada: local(d.delivered_at), recibe: d.received_by}));
    if (q.formato === 'csv') {
      return enviarCsv(reply, `manifiesto-${fecha}.csv`,
        ['Clínica', 'Envío', 'Destino', 'Método', 'Bultos', 'Órdenes', 'UP', 'Estado', 'Salida', 'Entregada', 'Recibe'],
        items.map(i => [i.clinica, i.envio, i.destino, i.metodo_texto, i.bultos, i.ordenes.join(' '), i.unidades.join(' '), ESTADO_TEXTO[i.estado] ?? i.estado, i.salida, i.entregada, i.recibe]));
    }
    const clinicas = [...new Map(items.map(i => [i.customer_id, {customer_id: i.customer_id, clinica: i.clinica}])).values()]
      .map(k => ({...k, envios: items.filter(i => i.customer_id === k.customer_id).length}));
    return {fecha, cliente: q.cliente ?? null, total: items.length, clinicas, items};
  });

  read('/api/v1/logistica/envios/:id', LEER, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const s = (await cargarEnvios(c, config, 's.id=$2', [id]))[0];
    if (!s) throw new ApiError(404, 'NO_ENCONTRADO');
    const evidencias = (await c.query(`SELECT a.id,a.file_name,a.media_type,a.category,${isoText('a.uploaded_at')} AS uploaded_at,u.display_name AS uploaded_by
      FROM attachments a JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.uploaded_by)
      WHERE a.laboratory_id=$1 AND a.entity='envio' AND a.entity_id=$2 AND a.withdrawn_at IS NULL ORDER BY a.uploaded_at DESC`, [config.labId, id])).rows;
    return {...s, etapa: etapaEnvio(s), preparacion: preparacion(s), custodio: custodioDe(s), siguiente_accion: siguienteAccion(s, etapaEnvio(s)), evidencias};
  });

  // Almacén de salida: celdas con ocupación y bultos sellados pendientes de ubicar.
  read('/api/v1/logistica/almacen', LEER, async (c) => {
    const celdas = (await c.query(`SELECT cl.id,cl.code,cl.capacity,cl.blocked,cl.block_reason,cl.active,cl.revision::text AS revision,
      coalesce((SELECT json_agg(json_build_object('package_id',p.id,'package_code',p.code,'shipment_id',s.id,'shipment_code',s.code,'destino',s.destination_name,
        'revision',p.revision::text,'located_at',${isoText('p.located_at')},
        'folios',(SELECT array_agg(DISTINCT oa.folio) FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
          JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) WHERE su.laboratory_id=p.laboratory_id AND su.package_id=p.id AND su.removed_at IS NULL),
        'units',(SELECT array_agg(pu.code ORDER BY pu.unit_number) FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
          WHERE su.laboratory_id=p.laboratory_id AND su.package_id=p.id AND su.removed_at IS NULL)) ORDER BY p.code)
        FROM logistics_packages p JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(p.laboratory_id,p.shipment_id)
        WHERE p.laboratory_id=cl.laboratory_id AND p.cell_id=cl.id),'[]') AS packages
      FROM logistics_cells cl WHERE cl.laboratory_id=$1 AND cl.active ORDER BY cl.code`, [config.labId])).rows;
    const pendientes = (await c.query(`SELECT p.id,p.code,p.revision::text AS revision,s.id AS shipment_id,s.code AS shipment_code,s.destination_name AS destino,
      ${isoText('p.sealed_at')} AS sealed_at,
      (SELECT array_agg(DISTINCT oa.folio) FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) WHERE su.laboratory_id=p.laboratory_id AND su.package_id=p.id AND su.removed_at IS NULL) AS folios,
      (SELECT array_agg(pu.code ORDER BY pu.unit_number) FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
        WHERE su.laboratory_id=p.laboratory_id AND su.package_id=p.id AND su.removed_at IS NULL) AS units
      FROM logistics_packages p JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(p.laboratory_id,p.shipment_id)
      WHERE p.laboratory_id=$1 AND p.status='sellado' AND p.cell_id IS NULL AND s.status IN ('abierta','resguardo') ORDER BY p.sealed_at`, [config.labId])).rows;
    const conteo = {ocupadas: celdas.filter(x => x.packages.length > 0).length, bloqueadas: celdas.filter(x => x.blocked).length,
      libres: celdas.filter(x => !x.blocked && x.packages.length < x.capacity).length, total: celdas.length};
    return {celdas, pendientes, conteo};
  });

  // Despacho: rutas de la fecha (y rutas aún en curso), con paradas, carga y solicitudes de despacho (envíos abiertos).
  read('/api/v1/logistica/rutas', LEER, async (c, req) => {
    const q = parse(z.strictObject({fecha: isoDate.optional()}), req.query ?? {});
    const today = await hoy(c, config);
    const fecha = q.fecha ?? today;
    const rutas = (await c.query(`SELECT r.id,r.code,r.route_date::text AS route_date,r.status,r.zone_code,r.capacity_bultos,to_char(r.window_start,'HH24:MI') AS window_start,
      to_char(r.window_end,'HH24:MI') AS window_end,r.notes,r.revision::text AS revision,r.courier_staff_id,sm.display_name AS courier_name,si.code AS site_code,
      si.display_name AS site_name,${isoText('r.published_at')} AS published_at,${isoText('r.started_at')} AS started_at,${isoText('r.closed_at')} AS closed_at,r.cancel_reason
      FROM logistics_routes r JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(r.laboratory_id,r.courier_staff_id)
      LEFT JOIN sites si ON (si.laboratory_id,si.id)=(r.laboratory_id,r.site_id)
      WHERE r.laboratory_id=$1 AND (r.route_date=$2::date OR r.status='en_ruta') ORDER BY r.route_date,r.code`, [config.labId, fecha])).rows;
    const envios = (await cargarEnvios(c, config, "s.status IN ('abierta','resguardo','en_ruta') OR (s.status='entregada' AND s.route_id=ANY($2::uuid[]))", [rutas.map(r => r.id)]))
      .map(s => ({...s, etapa: etapaEnvio(s), preparacion: preparacion(s)}));
    for (const r of rutas) {
      r.paradas = envios.filter(s => s.route_id === r.id).sort((a, b) => a.stop_sequence - b.stop_sequence)
        .map(s => ({shipment_id: s.id, code: s.code, destino: s.destination_name, zone_code: s.zone_code, stop_sequence: s.stop_sequence, status: s.status,
          etapa: s.etapa, bultos: s.packages.length, por_llevar: bultosPorLlevar(s), ventana: s.window_start ? `${s.window_start}–${s.window_end}` : null, window_date: s.window_date,
          collect_on_delivery: s.collect_on_delivery, revision: s.revision, folios: [...new Set(s.units.map(u => u.folio))]}));
      r.carga_bultos = r.paradas.reduce((a, p) => a + p.por_llevar, 0);
    }
    const solicitudes = envios.filter(sinSalir).map(s => {
      const p = s.preparacion;
      const faltantes = [!p.liberacion_tecnica && 'liberación técnica', !p.empacado && 'empaque/sellado', !p.ubicado && 'ubicación en almacén',
        !p.ventana && 'ventana confirmada', p.incidencias_abiertas && 'incidencias abiertas'].filter(Boolean);
      return {shipment_id: s.id, code: s.code, destino: s.destination_name, sede: s.site_name, zone_code: s.zone_code, bultos: s.packages.length,
        ventana: s.window_start ? `${s.window_start}–${s.window_end}` : null, window_date: s.window_date, cobro: s.collect_on_delivery,
        route_id: s.route_id, route_code: s.route_code, route_status: s.route_status, etapa: s.etapa, faltantes, revision: s.revision,
        estado: !s.route_id ? 'pendiente' : s.route_status === 'borrador' ? 'asignada' : 'publicada', folios: [...new Set(s.units.map(u => u.folio))],
        material: s.material, material_pendiente: s.material_pendiente};
    });
    return {today, fecha, rutas, solicitudes, despacho: await ajusteOpcional(c, config, 'logistica.despacho')};
  });

  // Vista del mensajero: rutas publicadas o en curso del mensajero en la fecha, paradas y recolecciones asignadas.
  // LOG-03 (P-3): el rol «Mensajero» (solo logistica.mensajero) ve únicamente su ruta: la lista de mensajeros es solo él, pedir la
  // ruta de otro es 404 y no hay recolecciones ni la ruta «de cualquiera» como respaldo.
  read('/api/v1/logistica/mensajero', [...LEER, ...MENSAJERO], async (c, req, auth) => {
    const soloPropio = !puede(auth, LEER);
    const q = parse(z.strictObject({staff_id: uuid.optional(), fecha: isoDate.optional()}), req.query ?? {});
    const today = await hoy(c, config);
    const fecha = q.fecha ?? today;
    const couriers = (await c.query(`SELECT id,display_name AS name,user_id FROM staff_members WHERE laboratory_id=$1 AND active AND 'mensajero'=ANY(operational_roles)
      AND ($2::uuid IS NULL OR user_id=$2) ORDER BY display_name`, [config.labId, soloPropio ? auth.user_id : null])).rows;
    let staffId = q.staff_id ?? couriers.find(x => x.user_id === auth.user_id)?.id ?? null;
    if (!staffId && !soloPropio) staffId = (await c.query(`SELECT courier_staff_id FROM logistics_routes WHERE laboratory_id=$1 AND route_date=$2::date AND status IN ('publicada','en_ruta')
      ORDER BY code LIMIT 1`, [config.labId, fecha])).rows[0]?.courier_staff_id ?? couriers[0]?.id ?? null;
    if (q.staff_id && !couriers.some(x => x.id === q.staff_id)) throw new ApiError(404, 'NO_ENCONTRADO');
    const courier = couriers.find(x => x.id === staffId) ?? null;
    const rutas = staffId ? (await c.query(`SELECT r.id,r.code,r.status,r.route_date::text AS route_date,r.zone_code,si.display_name AS site_name,r.revision::text AS revision
      FROM logistics_routes r LEFT JOIN sites si ON (si.laboratory_id,si.id)=(r.laboratory_id,r.site_id)
      WHERE r.laboratory_id=$1 AND r.courier_staff_id=$2 AND r.status IN ('publicada','en_ruta','cerrada') AND (r.route_date=$3::date OR r.status='en_ruta')
      ORDER BY r.route_date,r.code`, [config.labId, staffId, fecha])).rows : [];
    const envios = rutas.length ? await cargarEnvios(c, config, 's.route_id=ANY($2::uuid[])', [rutas.map(r => r.id)]) : [];
    const evid = envios.length ? (await c.query(`SELECT a.entity_id,count(*)::int AS n FROM attachments a JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(a.laboratory_id,a.entity_id)
      WHERE a.laboratory_id=$1 AND a.entity='envio' AND a.entity_id=ANY($2::uuid[]) AND a.withdrawn_at IS NULL AND a.category='evidencia_entrega' AND a.media_type LIKE 'image/%'
        AND s.loaded_at IS NOT NULL AND a.uploaded_at>=s.loaded_at GROUP BY a.entity_id`, [config.labId, envios.map(s => s.id)])).rows : [];
    const evidMap = new Map(evid.map(e => [e.entity_id, e.n]));
    const sinUsar = envios.length ? (await c.query(`SELECT s.id,count(*)::int AS n FROM attachments a JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(a.laboratory_id,a.entity_id)
      WHERE a.laboratory_id=$1 AND s.id=ANY($2::uuid[]) AND ${EVIDENCIA_SIN_USAR_SQL} GROUP BY s.id`, [config.labId, envios.map(s => s.id)])).rows : [];
    const sinUsarMap = new Map(sinUsar.map(e => [e.id, e.n]));
    for (const r of rutas) {
      r.paradas = envios.filter(s => s.route_id === r.id).sort((a, b) => a.stop_sequence - b.stop_sequence).map(s => {
        const d = s.dispatch && !s.dispatch.closed && s.dispatch.delivered_count + s.dispatch.returned_count < s.dispatch.packages_count ? s.dispatch : null;
        const estado = s.status === 'entregada' ? 'entregado' : sinSalir(s) ? 'pendiente'
          : d?.status === 'incidencia' ? 'incidencia' : d?.status === 'parcial' ? 'parcial' : 'en_ruta';
        return {shipment_id: s.id, code: s.code, destino: s.destination_name, direccion: s.delivery_address, zone_code: s.zone_code,
          ventana: s.window_start ? `${s.window_start}–${s.window_end}` : null, window_date: s.window_date, bultos: s.packages.length,
          bultos_en_ruta: s.packages.filter(p => p.status === 'en_ruta').map(p => ({id: p.id, code: p.code})),
          bultos_entregados: s.packages.filter(p => p.status === 'entregado').length, cobro: s.collect_on_delivery, estado, status: s.status,
          preparacion: preparacion(s), dispatch: s.dispatch, incidencias: s.incidents, evidencias: evidMap.get(s.id) ?? 0, evidencias_sin_usar: sinUsarMap.get(s.id) ?? 0, revision: s.revision,
          folios: [...new Set(s.units.map(u => u.folio))], stop_sequence: s.stop_sequence, material_pendiente: s.material_pendiente, resguardo: resguardoDe(s)};
      });
    }
    const recolecciones = staffId && !soloPropio ? (await c.query(`SELECT p.id,p.code,p.origin_name,p.address,to_char(p.window_start,'HH24:MI') AS window_start,
      to_char(p.window_end,'HH24:MI') AS window_end,p.expected_cases,p.collected_cases,p.status,p.revision::text AS revision FROM logistics_pickups p
      WHERE p.laboratory_id=$1 AND p.courier_staff_id=$2 AND p.pickup_date=$3::date AND p.status<>'cancelada' ORDER BY p.window_start NULLS LAST,p.code`,
      [config.labId, staffId, fecha])).rows : [];
    return {today, fecha, timezone: config.laboratoryTimezone, solo_propio: soloPropio, couriers, courier, rutas, recolecciones, entrega: await ajusteOpcional(c, config, 'logistica.entrega')};
  });

  // Recepción final: acuses de entrega (un despacho = una salida del envío a ruta).
  read('/api/v1/logistica/acuses', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['en_ruta', 'entregado', 'parcial', 'incidencia', 'devuelto']).optional(),
      dias: z.coerce.number().int().min(0).max(365).optional().default(30)}), req.query ?? {});
    const verCaja = puede(auth, CAJA_LEER);
    const items = (await c.query(`SELECT d.id,d.code,d.status,d.packages_count,d.delivered_count,d.returned_count,d.received_by,d.evidence_summary,
      ${isoText('d.loaded_at')} AS loaded_at,${isoText('d.delivered_at')} AS delivered_at,${isoText('d.returned_at')} AS returned_at,d.return_reason,
      ${isoText('d.closed_at')} AS closed_at,cb.display_name AS closed_by,d.revision::text AS revision,s.id AS shipment_id,s.code AS shipment_code,
      s.destination_name AS destino,s.status AS shipment_status,s.revision::text AS shipment_revision,
      s.return_attempts,s.resguardo_reason,${isoText('s.resguardo_since')} AS resguardo_since,r.code AS route_code,sm.display_name AS courier,
      (SELECT array_agg(DISTINCT oa.folio) FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) WHERE su.laboratory_id=s.laboratory_id AND su.shipment_id=s.id AND su.removed_at IS NULL) AS folios,
      (SELECT count(*) FROM attachments a WHERE a.laboratory_id=d.laboratory_id AND a.entity='envio' AND a.entity_id=s.id AND a.withdrawn_at IS NULL
        AND a.category='evidencia_entrega' AND a.media_type LIKE 'image/%' AND a.uploaded_at>=d.loaded_at)::int AS evidencias,
      (SELECT count(*) FROM attachments a WHERE a.laboratory_id=d.laboratory_id AND ${EVIDENCIA_SIN_USAR_SQL})::int AS evidencias_sin_usar,
      (SELECT count(*) FROM logistics_incidents i WHERE i.laboratory_id=d.laboratory_id AND i.dispatch_id=d.id AND i.status='abierta')::int AS incidencias_abiertas,
      (SELECT json_agg(json_build_object('folio',x.folio,'amount',x.amount::text,'status',x.status)) FROM logistics_cash_custody x
        WHERE x.laboratory_id=d.laboratory_id AND x.dispatch_id=d.id) AS efectivo
      FROM logistics_dispatches d JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(d.laboratory_id,d.shipment_id)
      JOIN logistics_routes r ON (r.laboratory_id,r.id)=(d.laboratory_id,d.route_id) JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(d.laboratory_id,d.courier_staff_id)
      LEFT JOIN users cb ON (cb.laboratory_id,cb.id)=(d.laboratory_id,d.closed_by)
      WHERE d.laboratory_id=$1 AND ($2::text IS NULL OR d.status=$2) AND (d.closed_at IS NULL OR d.loaded_at>clock_timestamp()-make_interval(days=>$3::int))
      ORDER BY d.dispatch_number DESC LIMIT 500`, [config.labId, q.estado ?? null, q.dias])).rows;
    for (const it of items) {
      // Sin permiso de caja: solo se indica que hubo cobro, sin importe.
      if (!verCaja) it.efectivo = it.efectivo ? it.efectivo.map(x => ({folio: x.folio, status: x.status})) : null;
      it.pendientes = it.packages_count - it.delivered_count - it.returned_count;
      it.cierre = it.closed_at ? 'cerrado' : 'pendiente';
      it.resguardo = resguardoDe({status: it.shipment_status, resguardo_reason: it.resguardo_reason, return_attempts: it.return_attempts, resguardo_since: it.resguardo_since});
      delete it.resguardo_reason; delete it.resguardo_since; delete it.return_attempts;
    }
    return {items, caja_visible: verCaja};
  });

  // Recolecciones (entrada de impresiones/modelos) con órdenes vinculadas e incidencias abiertas.
  read('/api/v1/logistica/recolecciones', LEER, async (c, req) => {
    const q = parse(z.strictObject({fecha: isoDate.optional(), estado: z.enum(['programada', 'en_ruta', 'recolectada', 'recibida', 'cancelada']).optional(),
      pendientes_vincular: z.enum(['0', '1']).optional()}), req.query ?? {});
    const items = (await c.query(`SELECT p.id,p.code,p.customer_id,p.origin_name,p.address,p.zone_code,p.pickup_date::text AS pickup_date,
      to_char(p.window_start,'HH24:MI') AS window_start,to_char(p.window_end,'HH24:MI') AS window_end,p.courier_staff_id,sm.display_name AS courier,
      p.expected_cases,p.collected_cases,${isoText('p.collected_at')} AS collected_at,p.received_cases,${isoText('p.received_at')} AS received_at,
      ru.display_name AS received_by,p.status,p.notes,p.cancel_reason,p.revision::text AS revision,
      coalesce((SELECT json_agg(json_build_object('link_id',po.id,'order_id',po.order_id,'folio',oa.folio,'linked_at',${isoText('po.linked_at')}) ORDER BY oa.folio)
        FROM logistics_pickup_orders po JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(po.laboratory_id,po.order_id)
        WHERE po.laboratory_id=p.laboratory_id AND po.pickup_id=p.id AND po.unlinked_at IS NULL),'[]') AS orders,
      coalesce((SELECT json_agg(json_build_object('id',i.id,'code',i.code,'type_code',i.type_code,'description',i.description,'revision',i.revision::text))
        FROM logistics_incidents i WHERE i.laboratory_id=p.laboratory_id AND i.pickup_id=p.id AND i.status='abierta'),'[]') AS incidents
      FROM logistics_pickups p LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(p.laboratory_id,p.courier_staff_id)
      LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=(p.laboratory_id,p.received_by)
      WHERE p.laboratory_id=$1 AND ($2::date IS NULL OR p.pickup_date=$2::date) AND ($3::text IS NULL OR p.status=$3)
        AND (NOT $4::boolean OR (p.status='recibida' AND NOT EXISTS(SELECT 1 FROM logistics_pickup_orders po WHERE po.laboratory_id=p.laboratory_id AND po.pickup_id=p.id AND po.unlinked_at IS NULL)))
      ORDER BY p.pickup_date DESC,p.window_start NULLS LAST,p.code LIMIT 500`, [config.labId, q.fecha ?? null, q.estado ?? null, q.pendientes_vincular === '1'])).rows;
    return {today: await hoy(c, config), items};
  });

  // Órdenes del mismo cliente que pueden vincularse a la recolección (la captura vive en /ordenes; aquí no se crean).
  read('/api/v1/logistica/recolecciones/:id/ordenes-candidatas', LEER, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const p = (await c.query('SELECT customer_id FROM logistics_pickups WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rows[0];
    if (!p) throw new ApiError(404, 'NO_ENCONTRADO');
    const items = (await c.query(`SELECT o.id AS order_id,oa.folio,oa.review_status,d.display_name AS dentist_name,${isoText('o.submitted_at')} AS submitted_at,
      (SELECT string_agg(cv.display_name,' + ' ORDER BY w.position) FROM works w JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
        WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL) AS works
      FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
      WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL AND o.submitted_at>clock_timestamp()-interval '120 days'
        AND NOT EXISTS(SELECT 1 FROM logistics_pickup_orders po WHERE po.laboratory_id=o.laboratory_id AND po.pickup_id=$3 AND po.order_id=o.id AND po.unlinked_at IS NULL)
      ORDER BY o.submitted_at DESC LIMIT 100`, [config.labId, p.customer_id, id])).rows;
    return {items};
  });

  // Cadena de custodia por folio (orden): pasos derivados de hechos y bultos con su custodio vigente.
  read('/api/v1/logistica/custodia', LEER, async (c, req) => {
    const q = parse(z.strictObject({q: z.string().trim().max(80).optional(), dias: z.coerce.number().int().min(1).max(365).optional().default(30)}), req.query ?? {});
    const today = await hoy(c, config);
    const ordenes = (await c.query(`SELECT DISTINCT o.id AS order_id,oa.folio,oa.priority,cu.display_name AS customer_name,oa.committed_due_date::text AS due
      FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      JOIN production_units pu ON (pu.laboratory_id,pu.order_id)=(o.laboratory_id,o.id)
      WHERE o.laboratory_id=$1 AND (pu.status='lista'
        OR EXISTS(SELECT 1 FROM logistics_shipment_units su JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(su.laboratory_id,su.shipment_id)
          WHERE su.laboratory_id=pu.laboratory_id AND su.unit_id=pu.id AND (s.status IN ('abierta','resguardo','en_ruta') OR s.created_at>clock_timestamp()-make_interval(days=>$2::int))))
        AND ($3::text IS NULL OR oa.folio ILIKE '%'||$3||'%' OR cu.display_name ILIKE '%'||$3||'%')
      ORDER BY oa.folio DESC LIMIT 200`, [config.labId, q.dias, q.q || null])).rows;
    if (!ordenes.length) return {today, items: []};
    const ids = ordenes.map(o => o.order_id);
    const unidades = (await c.query(`SELECT pu.id,pu.code,pu.order_id,pu.status,st.label AS station_label,cv.display_name AS work_name,
      (SELECT ${isoText('max(e.at)')} FROM production_unit_events e WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id AND e.type='lista') AS released_at,
      ${isoText('pu.delivered_at')} AS delivered_at
      FROM production_units pu JOIN stations st ON (st.laboratory_id,st.id)=(pu.laboratory_id,pu.station_id)
      JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      WHERE pu.laboratory_id=$1 AND pu.order_id=ANY($2::uuid[]) ORDER BY pu.unit_number`, [config.labId, ids])).rows;
    const envios = await cargarEnvios(c, config, `s.id IN (SELECT su.shipment_id FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
      WHERE su.laboratory_id=$1 AND pu.order_id=ANY($2::uuid[])) AND s.status<>'cancelada'`, [ids]);
    const entregas = (await c.query(`SELECT d.order_id,d.source,d.received_by,${isoText('d.delivered_at')} AS delivered_at FROM order_deliveries d
      WHERE d.laboratory_id=$1 AND d.order_id=ANY($2::uuid[]) ORDER BY d.delivered_at`, [config.labId, ids])).rows;
    const items = ordenes.map(o => {
      const ups = unidades.filter(u => u.order_id === o.order_id);
      const mios = envios.filter(s => s.units.some(u => u.order_id === o.order_id));
      const upIds = new Set(ups.map(u => u.id));
      const pk = mios.flatMap(s => s.packages.filter(p => s.units.some(u => u.package_id === p.id && upIds.has(u.unit_id))).map(p => ({...p, shipment_code: s.code, route_code: s.route_code,
        courier: s.courier_name, route_status: s.route_status})));
      const consolidadas = ups.filter(u => mios.some(s => s.units.some(x => x.unit_id === u.id)));
      const est = (todos, algunos) => (todos ? 'ok' : algunos ? 'parcial' : 'pendiente');
      const incid = mios.flatMap(s => s.incidents);
      const ent = entregas.filter(e => e.order_id === o.order_id);
      const devuelto = mios.some(s => s.dispatch?.returned_count > 0 && sinSalir(s));
      const pasos = [
        {key: 'liberacion', estado: est(ups.every(u => ['lista', 'entregada'].includes(u.status)), ups.some(u => ['lista', 'entregada'].includes(u.status))),
          detalle: ups.map(u => `${u.code}: ${u.status === 'en_flujo' ? `en ${u.station_label}` : u.released_at ? `liberada ${local(u.released_at, config.laboratoryTimezone)}` : u.status}`).join(' · ')},
        {key: 'consolidacion', estado: incid.some(i => i.stage === 'consolidacion') ? 'excepcion' : est(consolidadas.length === ups.length && ups.length > 0, consolidadas.length > 0),
          detalle: mios.length ? mios.map(s => `${s.code} (${s.units.length} partida(s) → ${s.packages.length} bulto(s))`).join(' · ') : 'Sin consolidación'},
        {key: 'empaque', estado: est(pk.length > 0 && pk.every(p => p.status !== 'abierto'), pk.some(p => p.status !== 'abierto')),
          detalle: pk.length ? pk.map(p => `${p.code}: ${p.status === 'abierto' ? 'en empaque' : `sellado${p.seal_number ? ` · sello ${p.seal_number}` : ''}`}`).join(' · ') : 'Sin bultos'},
        {key: 'almacen', estado: est(pk.length > 0 && pk.every(p => p.cell_id || ['en_ruta', 'entregado'].includes(p.status)), pk.some(p => p.cell_id || ['en_ruta', 'entregado'].includes(p.status))),
          detalle: pk.length ? pk.map(p => `${p.code}: ${p.cell_code ? `celda ${p.cell_code}` : ['en_ruta', 'entregado'].includes(p.status) ? 'salió del almacén' : 'sin ubicar'}`).join(' · ') : 'Sin ubicar'},
        {key: 'despacho', estado: est(mios.length > 0 && mios.every(s => s.route_id && s.route_status !== 'borrador') || ent.length > 0 && ups.every(u => u.status === 'entregada'),
          mios.some(s => s.route_id)), detalle: mios.filter(s => s.route_code).map(s => `${s.code} → ${s.route_code} (${s.route_status})`).join(' · ') || 'Sin ruta asignada'},
        {key: 'mensajero', estado: est(pk.length > 0 && pk.every(p => ['en_ruta', 'entregado'].includes(p.status)), pk.some(p => ['en_ruta', 'entregado'].includes(p.status))),
          detalle: mios.filter(s => s.dispatch).map(s => `${s.dispatch.code} · ${s.courier_name ?? 'mensajero'} · cargado ${local(s.dispatch.loaded_at, config.laboratoryTimezone)}`).join(' · ') || 'Sin salida a ruta'},
        {key: 'acuse', estado: incid.some(i => i.stage === 'entrega') ? 'excepcion' : devuelto ? 'devuelto'
          : est(ups.length > 0 && ups.every(u => u.status === 'entregada'), ups.some(u => u.status === 'entregada')),
          detalle: ent.length ? ent.map(e => `${e.source === 'logistica' ? 'Logística' : 'Tablero'} · recibe ${e.received_by} · ${local(e.delivered_at, config.laboratoryTimezone)}`).join(' · ')
            : devuelto ? 'Devuelto al laboratorio; pendiente de nueva salida' : 'Sin acuse de entrega'},
      ];
      return {order_id: o.order_id, folio: o.folio, customer_name: o.customer_name, priority: o.priority, committed_due_date: o.due,
        atrasada: Boolean(o.due && o.due < today && ups.some(u => ['en_flujo', 'lista'].includes(u.status))), concepto: [...new Set(ups.map(u => u.work_name))].join(' + '),
        units: ups.map(u => ({unit_id: u.id, unit_code: u.code, status: u.status, station_label: u.station_label})),
        envios: mios.map(s => ({id: s.id, code: s.code, status: s.status, etapa: etapaEnvio(s)})),
        bultos: pk.map(p => ({id: p.id, code: p.code, status: p.status, cell_code: p.cell_code, custodian: p.custodian, shipment_code: p.shipment_code})),
        pasos, devuelto};
    });
    return {today, items};
  });

  read('/api/v1/logistica/custodia/bultos/:id/eventos', LEER, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const pkg = (await c.query(`SELECT p.id,p.code,p.status,s.code AS shipment_code,s.destination_name FROM logistics_packages p
      JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(p.laboratory_id,p.shipment_id) WHERE p.laboratory_id=$1 AND p.id=$2`, [config.labId, id])).rows[0];
    if (!pkg) throw new ApiError(404, 'NO_ENCONTRADO');
    const items = (await c.query(`SELECT e.seq,e.type,e.custodian_kind,sm.display_name AS custodian_staff,cl.code AS cell_code,r.code AS route_code,d.code AS dispatch_code,
      e.received_by,e.detail,e.data,u.display_name AS actor,${isoText('e.at')} AS at FROM logistics_custody_events e
      JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id) LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(e.laboratory_id,e.custodian_staff_id)
      LEFT JOIN logistics_cells cl ON (cl.laboratory_id,cl.id)=(e.laboratory_id,e.cell_id) LEFT JOIN logistics_routes r ON (r.laboratory_id,r.id)=(e.laboratory_id,e.route_id)
      LEFT JOIN logistics_dispatches d ON (d.laboratory_id,d.id)=(e.laboratory_id,e.dispatch_id)
      WHERE e.laboratory_id=$1 AND e.package_id=$2 ORDER BY e.seq`, [config.labId, id])).rows;
    return {package: pkg, items};
  });

  // Caja: custodia de efectivo (no son pagos). Totales en numeric de PostgreSQL, como texto.
  // AUD-02 (David, 2026-10-06): cada registro trae su última reapertura de la conciliación (`reapertura`: pago desvinculado, si
  // ese pago ya está reversado, motivo, quién y cuándo), para que Caja muestre por qué el efectivo volvió a «recibido» y que el
  // pago se reversó después; `payment_reversed` dice si el pago vinculado está reversado (con 073 no puede estarlo mientras el
  // efectivo esté conciliado).
  read('/api/v1/logistica/caja', CAJA_LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['en_custodia', 'entregado', 'recibido', 'diferencia', 'conciliado']).optional()}), req.query ?? {});
    const items = (await c.query(`SELECT x.id,x.folio,x.customer_id,x.order_id,cu.display_name AS customer_name,oa.folio AS order_folio,s.code AS shipment_code,d.code AS dispatch_code,
      x.courier_staff_id,sm.display_name AS courier,x.amount::text AS amount,x.expected_balance::text AS saldo_esperado,x.method,x.receipt_reference,x.note,${isoText('x.collected_at')} AS collected_at,
      rb.display_name AS recorded_by,x.status,${isoText('x.handed_over_at')} AS handed_over_at,hb.display_name AS handed_over_by,x.handed_over_by AS handed_over_by_id,
      x.handover_note,${isoText('x.received_at')} AS received_at,vb.display_name AS received_by,x.counted_amount::text AS counted_amount,
      (x.counted_amount-x.amount)::text AS difference,x.difference_reason,pg.folio AS payment_folio,(pg.reversed_at IS NOT NULL) AS payment_reversed,
      ${isoText('x.reconciled_at')} AS reconciled_at,x.revision::text AS revision,
      (SELECT json_build_object('payment_folio',rp.folio,'payment_reversed',rp.reversed_at IS NOT NULL,'reason',e.note,'by',eu.display_name,'at',${isoText('e.at')})
        FROM logistics_cash_events e JOIN payments rp ON (rp.laboratory_id,rp.id)=(e.laboratory_id,e.payment_id) JOIN users eu ON (eu.laboratory_id,eu.id)=(e.laboratory_id,e.actor_id)
        WHERE e.laboratory_id=x.laboratory_id AND e.custody_id=x.id AND e.type='conciliacion_reabierta' ORDER BY e.seq DESC LIMIT 1) AS reapertura
      FROM logistics_cash_custody x JOIN customers cu ON (cu.laboratory_id,cu.id)=(x.laboratory_id,x.customer_id)
      JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(x.laboratory_id,x.courier_staff_id) JOIN users rb ON (rb.laboratory_id,rb.id)=(x.laboratory_id,x.recorded_by)
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(x.laboratory_id,x.order_id) LEFT JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.shipment_id)
      LEFT JOIN logistics_dispatches d ON (d.laboratory_id,d.id)=(x.laboratory_id,x.dispatch_id)
      LEFT JOIN users hb ON (hb.laboratory_id,hb.id)=(x.laboratory_id,x.handed_over_by) LEFT JOIN users vb ON (vb.laboratory_id,vb.id)=(x.laboratory_id,x.received_by)
      LEFT JOIN payments pg ON (pg.laboratory_id,pg.id)=(x.laboratory_id,x.payment_id)
      WHERE x.laboratory_id=$1 AND ($2::text IS NULL OR x.status=$2) ORDER BY x.custody_number DESC LIMIT 500`, [config.labId, q.estado ?? null])).rows;
    const tot = (await c.query(`SELECT coalesce(sum(amount) FILTER (WHERE status='en_custodia'),0)::text AS en_custodia,
      coalesce(sum(amount) FILTER (WHERE status='entregado'),0)::text AS por_recibir,
      coalesce(sum(counted_amount-amount) FILTER (WHERE counted_amount IS NOT NULL),0)::text AS diferencias,
      count(*) FILTER (WHERE status='diferencia')::int AS con_diferencia
      FROM logistics_cash_custody WHERE laboratory_id=$1`, [config.labId])).rows[0];
    // DV-1201-06, DV-1201-11 y DV-1201-12 (David, 2026-12-01): el saldo esperado es el que tenía la orden cuando se registró el cobro
    // (`expected_balance`, no el saldo de hoy: un pago conciliado ya lo descontó). Los cobros anteriores a la 244 no lo traen: «Sin saldo»
    // (null), sin rellenar con el saldo actual. Solo lo ve quien tiene el permiso de Caja o el de Finanzas (SALDO_ESPERADO).
    const verSaldo = puede(auth, SALDO_ESPERADO);
    const dif = verSaldo ? new Map((await c.query(`SELECT x.id,(x.amount-x.expected_balance)::numeric(14,2)::text AS d FROM logistics_cash_custody x
      WHERE x.laboratory_id=$1 AND x.id=ANY($2::uuid[]) AND x.expected_balance IS NOT NULL`, [config.labId, items.map(it => it.id)])).rows.map(r => [r.id, r.d])) : new Map();
    for (const it of items) {
      it.es_mio = it.handed_over_by_id === auth.user_id;
      if (verSaldo) { it.diferencia_saldo = dif.get(it.id) ?? null; } else { delete it.saldo_esperado; }
    }
    return {items, totales: tot, permisos: {ver_saldo: verSaldo, registrar: puede(auth, CAJA), entregar: puede(auth, CAJA), recibir: puede(auth, FINANZAS), conciliar: puede(auth, FINANZAS), reabrir: puede(auth, FINANZAS)}};
  });

  // Pagos en efectivo ya registrados por Finanzas (contexto payments.manual.record) que pueden vincularse al registro.
  read('/api/v1/logistica/caja/:id/pagos-candidatos', FINANZAS, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const x = (await c.query('SELECT customer_id,(collected_at AT TIME ZONE $3)::date::text AS collected_on FROM logistics_cash_custody WHERE laboratory_id=$1 AND id=$2',
      [config.labId, id, config.laboratoryTimezone])).rows[0];
    if (!x) throw new ApiError(404, 'NO_ENCONTRADO');
    // Solo pagos en efectivo del cliente registrados en o después de la fecha del cobro y aún no vinculados.
    const items = (await c.query(`SELECT p.id,p.folio,p.amount::text AS amount,p.received_on::text AS received_on,p.reference FROM payments p
      WHERE p.laboratory_id=$1 AND p.customer_id=$2 AND p.method='efectivo' AND p.reversed_at IS NULL AND p.received_on>=$3::date
        AND NOT EXISTS(SELECT 1 FROM logistics_cash_custody y WHERE y.laboratory_id=p.laboratory_id AND y.payment_id=p.id)
      ORDER BY p.received_on DESC,p.payment_number DESC LIMIT 100`, [config.labId, x.customer_id, x.collected_on])).rows;
    return {items};
  });

  read('/api/v1/logistica/alertas', LEER, async (c, req, auth) => {
    const r = await calcularAlertas(c, config, auth);
    const ultima = (await c.query(`SELECT ${isoText('max(occurred_at)')} AS at FROM audit_entries WHERE laboratory_id=$1 AND module='logistica' AND action='alertas_evaluadas'`,
      [config.labId])).rows[0].at;
    // DV-1201-10: si falta el calendario (o su horario), Logística lo dice en un recuadro; el aviso de Resguardo no se manda.
    const aviso = puede(auth, OPERAR) || puede(auth, SUPERVISAR) ? await estadoAvisoResguardo(c, config, await hoy(c, config)) : null;
    return {...r, ultima_evaluacion: ultima, puede_evaluar: puede(auth, OPERAR),
      aviso_resguardo: aviso && {activo: aviso.activo, umbral_horas: aviso.umbral, motivo: aviso.motivo}};
  });
}

void requireAny;
