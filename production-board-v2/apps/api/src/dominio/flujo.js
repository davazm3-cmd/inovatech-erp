import {randomUUID} from 'node:crypto';
import {fail, labScope, notify, audit} from '../comun.js';
import {eventoOrden} from './ordenes.js';
import {bloquearClaves} from './inventarios.js';
import {confirmarPruebasAbiertas} from './captura-pruebas-produccion.js';

// Motor del flujo de la unidad de producción (UP = un trabajo incorporado, SPEC-02:251). La UP recorre los nodos de
// la versión de ruta congelada al incorporarla; su estación del tablero es la del nodo actual. Reglas del servidor:
//  - no se sale de Calidad sin un intento de inspección aprobado, sin excepciones; nunca se omite un nodo de Calidad
//    (toda versión publicada tiene Calidad antes de Entrega, validado al publicar);
//  - todo regreso exige tipo y causa, y vuelve a exigir inspección; un regreso de tipo «retrabajo» abre un retrabajo;
//  - completar el nodo de Entrega no entrega: la entrega es un registro explícito (entregarUnidades).

export async function nodosRuta(c, config, routeId, version) {
  return (await c.query(`SELECT n.ordinal,n.node_code,n.label,n.node_type,n.estimated_minutes,n.station_id,s.code AS station_code,s.kind AS station_kind,s.label AS station_label
    FROM route_nodes n JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)
    WHERE n.laboratory_id=$1 AND n.route_id=$2 AND n.version=$3 ORDER BY n.ordinal`, [config.labId, routeId, version])).rows;
}

// Primero la fila de la UP, sola; después, en otra consulta (otra instantánea), sus datos con la estación. Si otro avance la
// movió mientras se esperaba el bloqueo, con el join en la misma consulta PostgreSQL revalidaría la fila nueva contra la
// estación anterior y la UP parecería inexistente (404) en lugar de responder el conflicto de revisión.
// Una UP en espera (194) no se mueve: quien solo la lee o registra algo sin moverla (poner o liberar la espera, una no
// conformidad) pasa allowHold.
export async function unidadParaActualizar(c, config, unitId, expectedRevision, {allowDelivered = false, allowHold = false} = {}) {
  if (!(await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, unitId])).rowCount) {
    fail(404, 'NO_ENCONTRADO');
  }
  const unit = (await c.query(`SELECT pu.*,pu.revision::text AS revision_text,oa.folio,s.kind AS station_kind,s.code AS station_code
    FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
    JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
    WHERE pu.laboratory_id=$1 AND pu.id=$2`, [config.labId, unitId])).rows[0];
  if (expectedRevision !== undefined && unit.revision_text !== expectedRevision) fail(409, 'REVISION_CAMBIO', `la unidad cambió (revisión vigente ${unit.revision_text})`);
  if (unit.status === 'entregada' && !allowDelivered) fail(409, 'UNIDAD_ENTREGADA', 'la unidad ya fue entregada');
  if (unit.status === 'cancelada') fail(409, 'UNIDAD_CANCELADA', `la unidad ${unit.code} se canceló con la orden ${unit.folio}`);
  if (unit.on_hold_at && !allowHold) fail(409, 'UNIDAD_EN_ESPERA', `la unidad ${unit.code} está en espera (${unit.hold_reason}): libera la espera primero`);
  return unit;
}

export async function eventoUnidad(c, config, unit, ev) {
  const seq = (await c.query('SELECT coalesce(max(seq),0)+1 AS s FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2', [config.labId, unit.id])).rows[0].s;
  await c.query(`INSERT INTO production_unit_events(laboratory_id,id,unit_id,seq,type,from_node,to_node,from_station_id,to_station_id,return_type,cause,note,
    technician_staff_id,actor_id,operation_id,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [config.labId, randomUUID(), unit.id, seq, ev.type, ev.fromNode ?? null, ev.toNode ?? null, ev.fromStation ?? null, ev.toStation ?? null,
      ev.returnType ?? null, ev.cause ?? null, ev.note ?? null, ev.technician ?? null, ev.actor, ev.operation ?? null, ev.data ?? {}]);
}

// DEC-4 (David, 2026-11-30, DV-1130-08): un equipo bloqueado impide que entren piezas a su estación. Entrar es cualquier movimiento
// que coloca la UP en ella (avance, adelanto, regreso); la UP que ya está dentro sigue su camino. Quien tiene `produccion.supervisar`
// puede forzar la entrada con un motivo: queda como evento `excepcion` de la UP (con el bloqueo y el equipo), en el historial de la
// orden y en la auditoría. Sin permiso, 403; sin motivo, 422; sin forzar, 409 ESTACION_BLOQUEADA. Vigente = no liberado, ya
// iniciado y sin vencer (migración 027). Solo detiene la estación cuyo ajuste `block_stops` es «Detiene» (migración 239, David
// 2026-12-01: sin valor de fábrica; NULL o «Solo avisa» no detiene). Se evalúa en la misma transacción que mueve la UP.
export async function bloqueoVigenteDeEstacion(c, config, stationId) {
  return (await c.query(`SELECT b.code,e.code AS equipment_code,e.name AS equipment_name FROM equipment_blocks b
    JOIN equipment e ON (e.laboratory_id,e.id)=(b.laboratory_id,b.equipment_id)
    JOIN stations s ON (s.laboratory_id,s.id)=(b.laboratory_id,b.station_id) AND s.block_stops IS TRUE
    WHERE b.laboratory_id=$1 AND b.station_id=$2 AND b.released_at IS NULL AND b.starts_at<=clock_timestamp() AND (b.ends_at IS NULL OR b.ends_at>clock_timestamp())
    ORDER BY b.starts_at,b.block_number LIMIT 1`, [config.labId, stationId])).rows[0] ?? null;
}

export async function vigilarEstacionBloqueada(c, config, {unit, from, to, auth, operation, forzar = null}) {
  const motivo = forzar === null || forzar === undefined ? null : String(forzar).trim();
  if (motivo !== null && (!motivo || Array.from(motivo).length > 500)) fail(422, 'DATOS_INVALIDOS', 'el motivo para forzar el bloqueo es obligatorio (hasta 500 caracteres)');
  if (to.station_id === unit.station_id) return null;
  const b = await bloqueoVigenteDeEstacion(c, config, to.station_id);
  if (!b) return null;
  if (motivo === null) {
    fail(409, 'ESTACION_BLOQUEADA', `${to.station_label} está bloqueada por ${b.equipment_code} (${b.code}); un supervisor puede forzar la entrada con un motivo`);
  }
  if (!labScope(auth, 'produccion.supervisar')) fail(403, 'NO_AUTORIZADO', 'forzar un bloqueo de equipo exige produccion.supervisar');
  await eventoUnidad(c, config, unit, {type: 'excepcion', fromNode: from.ordinal, toNode: to.ordinal, fromStation: from.station_id, toStation: to.station_id, cause: motivo,
    actor: auth.user_id, operation, data: {origen: 'bloqueo_forzado', bloqueo: b.code, equipo: b.equipment_code}});
  await eventoOrden(c, config, {orderId: unit.order_id, actor: auth.user_id, type: 'up_bloqueo_forzado', title: `${unit.code} entra a ${to.station_label} con ${b.equipment_code} bloqueado`,
    detail: motivo, stationId: to.station_id, unitId: unit.id, data: {bloqueo: b.code, equipo: b.equipment_code}});
  await audit(c, config, {actor: auth.user_id, operation, module: 'produccion', entity: 'unidad', entityId: unit.id, action: 'bloqueo_forzado',
    data: {bloqueo: b.code, equipo: b.equipment_code, estacion: to.station_code, motivo}});
  return b;
}

// Coloca la UP en el nodo `to` (ya validado) y deja constancia. Entrar a Calidad o volver atrás reinicia la inspección.
async function colocar(c, config, unit, to, {actor, operation, quality}) {
  const status = to.station_kind === 'entrega' && quality === 'aprobada' ? 'lista' : 'en_flujo';
  await c.query(`UPDATE production_units SET node_ordinal=$3,station_id=$4,entered_at=clock_timestamp(),started_at=NULL,status=$5,quality_status=$6,revision=revision+1
    WHERE laboratory_id=$1 AND id=$2`, [config.labId, unit.id, to.ordinal, to.station_id, status, quality]);
  await eventoUnidad(c, config, unit, {type: 'entrada', toNode: to.ordinal, toStation: to.station_id, actor, operation});
  if (status === 'lista') await eventoUnidad(c, config, unit, {type: 'lista', toNode: to.ordinal, toStation: to.station_id, actor, operation});
  return status;
}

async function completarRetrabajosAbiertos(c, config, unit, actor, operation) {
  const open = (await c.query(`SELECT id,code FROM reworks WHERE laboratory_id=$1 AND unit_id=$2 AND station_id=$3 AND status='en_proceso' FOR UPDATE`,
    [config.labId, unit.id, unit.station_id])).rows;
  for (const r of open) {
    await c.query(`UPDATE reworks SET status='completado',completed_at=clock_timestamp(),completed_by=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
      [config.labId, r.id, actor]);
    await eventoUnidad(c, config, unit, {type: 'retrabajo_completado', fromNode: unit.node_ordinal, fromStation: unit.station_id, actor, operation, data: {rework_id: r.id, code: r.code}});
  }
  return open.length;
}

// Origen de la visita que termina con esta salida (AUD-08, David 2026-10-06; migración 062): una visita que nace de una
// corrección de ubicación no genera destajo, porque no hubo trabajo. Solo marca el evento: el flujo de producción no cambia.
// (El adelanto marca su propia salida en adelantarUnidad.)
// R19 (revisión de la etapa 3): un regreso «corrección de ubicación» del nodo F al nodo T obliga a completar otra vez cada nodo
// del tramo [T, F), no solo T. La salida de un nodo N repite sin trabajo si N ya tenía una salida y el último regreso que, desde
// entonces, llevó la UP a N o antes (to_node ≤ N < from_node) es una corrección de ubicación. Así:
//  · cada nodo del tramo de la corrección cobra una sola vez (su primera pasada);
//  · un nodo que la UP nunca había completado (lo saltó un adelanto) sí genera destajo al completarlo tras la corrección;
//  · si después de la corrección otro regreso (retorno operativo, retrabajo…) vuelve a llevarla antes de N, esa repetición la
//    provoca ese regreso y sigue la regla de siempre (DEC-3, abierta: hoy se paga).
async function origenDeLaVisita(c, config, unit) {
  const regreso = (await c.query(`SELECT r.return_type FROM production_unit_events r
    WHERE r.laboratory_id=$1 AND r.unit_id=$2 AND r.type='regreso' AND r.to_node<=$3 AND r.from_node>$3
      AND r.seq>(SELECT max(s.seq) FROM production_unit_events s WHERE s.laboratory_id=$1 AND s.unit_id=$2 AND s.type='salida' AND s.from_node=$3)
    ORDER BY r.seq DESC LIMIT 1`, [config.labId, unit.id, unit.node_ordinal])).rows[0];
  return regreso?.return_type === 'correccion-ubicacion' ? 'correccion_ubicacion' : null;
}

// Completa el nodo actual y entra al siguiente.
export async function avanzarUnidad(c, config, {unit, auth, operation, technician = null, participacion = null, nota = null, motivoPruebas = null, forzar = null}) {
  const nodes = await nodosRuta(c, config, unit.route_id, unit.route_version);
  const idx = nodes.findIndex(n => n.ordinal === unit.node_ordinal);
  const current = nodes[idx], next = nodes[idx + 1];
  if (!next) fail(409, 'FIN_DE_RUTA', 'la unidad está en el último nodo; registra la entrega');
  let quality = unit.quality_status;
  if (current.station_kind === 'calidad' && quality !== 'aprobada') fail(409, 'CALIDAD_PENDIENTE', 'liberar la inspección antes de salir de Calidad');
  await vigilarEstacionBloqueada(c, config, {unit, from: current, to: next, auth, operation, forzar});
  if(next.station_kind==='entrega')
    await confirmarPruebasAbiertas(c,config,{units:[unit],reason:motivoPruebas,auth,operation,action:'Terminar'});
  await completarRetrabajosAbiertos(c, config, unit, auth.user_id, operation);
  // Una visita sin destajo no lleva participación: su salida queda marcada y el destajo la muestra como tal.
  const origen = await origenDeLaVisita(c, config, unit);
  await eventoUnidad(c, config, unit, {type: 'salida', fromNode: current.ordinal, fromStation: current.station_id, toNode: next.ordinal, toStation: next.station_id,
    technician, note: nota, actor: auth.user_id, operation, data: origen ? {origen} : participacion ? {participacion} : {}});
  if (next.station_kind === 'calidad') quality = 'pendiente';
  const status = await colocar(c, config, unit, next, {actor: auth.user_id, operation, quality});
  await eventoOrden(c, config, {orderId: unit.order_id, actor: auth.user_id, type: 'up_avanzo', title: `${unit.code} → ${next.station_label}`,
    stationId: next.station_id, unitId: unit.id, data: {from: current.station_code, to: next.station_code}});
  return {from: current, to: next, status};
}

// Salto hacia adelante (Adelantar a…): solo supervisión, con motivo; nunca se omite un nodo de Calidad.
export async function adelantarUnidad(c, config, {unit, auth, operation, toNode, motivo, motivoPruebas = null, forzar = null}) {
  if (!labScope(auth, 'produccion.supervisar')) fail(403, 'NO_AUTORIZADO', 'adelantar exige produccion.supervisar');
  const nodes = await nodosRuta(c, config, unit.route_id, unit.route_version);
  const current = nodes.find(n => n.ordinal === unit.node_ordinal), to = nodes.find(n => n.ordinal === toNode);
  if (!to || to.ordinal <= current.ordinal) fail(422, 'DATOS_INVALIDOS', 'el nodo destino debe estar más adelante en la ruta');
  const skipped = nodes.filter(n => n.ordinal >= current.ordinal && n.ordinal < to.ordinal);
  if (skipped.some(n => n.station_kind === 'calidad') && unit.quality_status !== 'aprobada') fail(409, 'NO_SE_PUEDE_OMITIR_CALIDAD', 'no se omite la inspección');
  await vigilarEstacionBloqueada(c, config, {unit, from: current, to, auth, operation, forzar});
  if(to.station_kind==='entrega')
    await confirmarPruebasAbiertas(c,config,{units:[unit],reason:motivoPruebas,auth,operation,action:'Terminar'});
  await completarRetrabajosAbiertos(c, config, unit, auth.user_id, operation);
  // AUD-08: la visita que nace de un adelanto no genera destajo (origen marcado; 062 no admite su participación).
  await eventoUnidad(c, config, unit, {type: 'salida', fromNode: current.ordinal, fromStation: current.station_id, toNode: to.ordinal, toStation: to.station_id,
    actor: auth.user_id, operation, data: {origen: 'adelanto', omitidos: skipped.slice(1).map(n => n.node_code)}});
  await eventoUnidad(c, config, unit, {type: 'excepcion', fromNode: current.ordinal, fromStation: current.station_id, cause: motivo, actor: auth.user_id, operation});
  const quality = to.station_kind === 'calidad' ? 'pendiente' : unit.quality_status;
  const status = await colocar(c, config, unit, to, {actor: auth.user_id, operation, quality});
  await eventoOrden(c, config, {orderId: unit.order_id, actor: auth.user_id, type: 'up_adelantada', title: `${unit.code} adelantada a ${to.station_label}`,
    detail: motivo, stationId: to.station_id, unitId: unit.id});
  return {from: current, to, status};
}

// ── Unidades en Logística (AUD-05 y H-43) ──────────────────────────────────────────────────────────────────────────────
// Orden de bloqueo de Logística (modulos/logistica/base.js): envíos → bultos → order_admin → unidades. Sellar un bulto, cargar o
// entregar un envío y retirar una partida bloquean primero el envío; crear un envío o agregarle unidades toma las unidades FOR SHARE.
// Quien decide sobre una unidad según su partida (regresarla o cancelarla) bloquea antes los envíos donde está, después la unidad, y
// vuelve a leer partidas, envíos y bultos ya con los bloqueos (patrón de entregarOrden): lo que leyó antes de esperar puede haber
// cambiado mientras esperaba.
const PARTIDAS_SQL = `SELECT su.id,su.shipment_id,su.package_id,pu.id AS unit_id,pu.code,s.code AS shipment_code,s.status AS shipment_status,
    p.code AS package_code,p.status AS package_status,
    EXISTS(SELECT 1 FROM logistics_return_reviews x WHERE (x.laboratory_id,x.package_id)=(su.laboratory_id,su.package_id)
      AND (x.status='pendiente' OR (x.outcome='retener' AND x.released_at IS NULL))) AS en_calidad
  FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
  JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(su.laboratory_id,su.shipment_id)
  LEFT JOIN logistics_packages p ON (p.laboratory_id,p.id)=(su.laboratory_id,su.package_id)
  WHERE su.laboratory_id=$1 AND su.removed_at IS NULL AND pu.status IN ('en_flujo','lista')`;
async function bloquearEnvios(c, config, ids) {
  if (ids.length) await c.query('SELECT 1 FROM logistics_shipments WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE', [config.labId, ids]);
}
// Antes de bloquear las unidades: los envíos vigentes de sus partidas (de una orden o de unas unidades), bloqueados. Devuelve el
// conjunto bloqueado para partidasConBloqueo.
export async function bloquearEnviosDe(c, config, {orderId = null, unitIds = null}) {
  const ids = (await c.query(`SELECT DISTINCT su.shipment_id FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
    WHERE su.laboratory_id=$1 AND su.removed_at IS NULL AND ($2::uuid IS NULL OR pu.order_id=$2) AND ($3::uuid[] IS NULL OR pu.id=ANY($3::uuid[]))`,
  [config.labId, orderId, unitIds])).rows.map(r => r.shipment_id);
  await bloquearEnvios(c, config, ids);
  return new Set(ids);
}
// Con las unidades ya bloqueadas: sus partidas vigentes con el estado de su envío y de su bulto, leídas después de los bloqueos. Una
// partida nueva en un envío que no se bloqueó antes (se confirmó mientras se esperaba la unidad) bloquea también ese envío y se vuelve
// a leer, para que nadie lo selle ni lo cargue mientras se decide.
export async function partidasConBloqueo(c, config, {orderId = null, unitIds = null, bloqueados = new Set()}) {
  for (;;) {
    const partidas = (await c.query(`${PARTIDAS_SQL} AND ($2::uuid IS NULL OR pu.order_id=$2) AND ($3::uuid[] IS NULL OR pu.id=ANY($3::uuid[]))
      ORDER BY s.id,pu.unit_number`, [config.labId, orderId, unitIds])).rows;
    const nuevos = [...new Set(partidas.map(p => p.shipment_id))].filter(id => !bloqueados.has(id)).sort();
    if (!nuevos.length) return partidas;
    await bloquearEnvios(c, config, nuevos);
    nuevos.forEach(id => bloqueados.add(id));
  }
}
// Una unidad en un envío en ruta o en un bulto sellado la maneja Logística: nadie más decide sobre ella (D27 para cancelar; AUD-05,
// David 2026-10-06, para regresarla). `enRuta` y `sellado`: qué hace Logística antes, para el mensaje de cada rechazo.
export function rechazarSiLogistica(partidas, {enRuta, sellado}) {
  const ruta = partidas.filter(p => !['abierta', 'resguardo'].includes(p.shipment_status));
  if (ruta.length) fail(409, 'UNIDAD_EN_RUTA', `${ruta.map(p => `${p.code} va en ${p.shipment_code}`).join(', ')}: ${enRuta}`);
  const selladas = partidas.filter(p => p.package_id && p.package_status !== 'abierto');
  if (selladas.length) fail(409, 'BULTO_SELLADO', `${selladas.map(p => `${p.code} está en el bulto sellado ${p.package_code}${p.en_calidad ? ' (devuelto, pendiente de Calidad)' : ''}`).join(', ')}: ${sellado}`);
}

// Saca del envío abierto las partidas dadas (ya validadas con rechazarSiLogistica: ninguna en ruta ni en un bulto sellado), con su
// motivo, y deja en la custodia del bulto abierto el evento «unidad_retirada» (Logística la ve salir en la historia del bulto, como
// cuando la retira ella). Sube la revisión de cada envío tocado. Lo usan la cancelación (D27) y el regreso de una unidad (AUD-104).
// `detalle`: el texto de la custodia (por omisión «unidad · motivo»), acotado a los 500 caracteres del registro como eventoCustodia.
export async function retirarDeEnvios(c, config, partidas, {motivo, detalle = p => `${p.code} · ${motivo}`, preservarDetalle = false, actor, operation}) {
  const retiradas = [];
  for (const p of partidas) {
    await c.query('UPDATE logistics_shipment_units SET removed_at=clock_timestamp(),removed_by=$3,remove_reason=$4 WHERE laboratory_id=$1 AND id=$2',
      [config.labId, p.id, actor, motivo]);
    if (p.package_id) {
      const seq = (await c.query('SELECT coalesce(max(seq),0)+1 AS s FROM logistics_custody_events WHERE laboratory_id=$1 AND package_id=$2', [config.labId, p.package_id])).rows[0].s;
      await c.query(`INSERT INTO logistics_custody_events(laboratory_id,id,package_id,seq,type,custodian_kind,detail,actor_id,operation_id,data)
        VALUES($1,$2,$3,$4,'unidad_retirada','laboratorio',$5,$6,$7,$8)`, [config.labId, randomUUID(), p.package_id, seq, preservarDetalle ? detalle(p) : detalle(p).slice(0, 500),
        actor, operation, {unit_id: p.unit_id}]);
    }
    retiradas.push({unit: p.code, shipment: p.shipment_code, package: p.package_code ?? null});
  }
  for (const id of new Set(partidas.map(p => p.shipment_id))) {
    await c.query('UPDATE logistics_shipments SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, id]);
  }
  return retiradas;
}

// CX-04 (David, 2026-11-30): «retorno solo con supervisor» abarca TODO regreso de unidad, en cualquier estado (no solo 'lista'): regresar
// a una estación anterior exige `produccion.supervisar`. Solo queda exento el retrabajo de Calidad con no conformidad (AUD-103).
// Regreso a un nodo anterior con tipo y causa. El tipo «retrabajo» abre un retrabajo en la estación destino.
// AUD-04 (David, 2026-10-06; ampliada a todo regreso por CX-04): regresar una unidad exige supervisión de producción (`produccion.supervisar`) y motivo (la
// causa, obligatoria en los dos comandos que regresan: el tablero y el retrabajo de Calidad). Su orden, si llegó a Terminada, ya no
// se cancela aunque vuelva a producción (marca de la 072).
// AUD-103 (David, 2026-10-08): el retrabajo de Calidad con su no conformidad y su motivo no pide supervisión para rehacer una
// unidad lista: la NC y el motivo son el control. El regreso desde el tablero de Producción sigue exigiéndola, y el retrabajo de
// Calidad sin no conformidad también (como hoy). La marca de Terminada no cambia: la orden sigue sin cancelarse.
// AUD-114 (David, 2026-10-08): solo exime una no conformidad de la misma unidad, abierta y sin retrabajo; crearRetrabajo
// (modulos/calidad.js) la valida y la bloquea antes de llamar aquí, y rechaza con 409 la cerrada o ya usada.
// AUD-05 (David, 2026-10-06): mientras la unidad esté en un bulto sellado o en un envío en ruta, manda Logística: el regreso se
// rechaza, como la cancelación. Quien llama bloquea antes los envíos de la unidad (bloquearEnviosDe) y después la unidad.
// AUD-104 (David, 2026-10-08): si está en un envío abierto (en un bulto abierto o aún sin bulto), al regresarla sale del bulto y del
// envío con el motivo del regreso, como en la cancelación; Logística la ve salir (custodia del bulto). Ya no está liberada en
// Entrega, así que no se queda en un envío que podría sellarse o cargarse mientras vuelve a producción.
// David, 2026-11-30: la «corrección de ubicación» (`tipo: 'correccion-ubicacion'`, modulos/produccion.js) también exige produccion.supervisar,
// como todo regreso sin no conformidad: pasa por esta misma compuerta.
export async function regresarUnidad(c, config, {unit, auth, operation, toNode, tipo, causa, nota, retrabajo = null, enviosBloqueados = new Set(), forzar = null}) {
  if (!(retrabajo?.nonconformity_id) && !labScope(auth, 'produccion.supervisar')) {
    fail(403, 'NO_AUTORIZADO', retrabajo
      ? `rehacer ${unit.code} desde Calidad exige su no conformidad o supervisión de producción (produccion.supervisar)`
      : `regresar ${unit.code} a una estación anterior exige supervisión de producción (produccion.supervisar)`);
  }
  const partidas = await partidasConBloqueo(c, config, {unitIds: [unit.id], bloqueados: enviosBloqueados});
  rechazarSiLogistica(partidas, {
    enRuta: 'Logística la entrega o recibe la devolución antes de regresarla', sellado: 'Logística abre el bulto o retira la unidad antes de regresarla'});
  const nodes = await nodosRuta(c, config, unit.route_id, unit.route_version);
  const current = nodes.find(n => n.ordinal === unit.node_ordinal), to = nodes.find(n => n.ordinal === toNode);
  if (!to || to.ordinal >= current.ordinal) fail(422, 'DATOS_INVALIDOS', 'el nodo destino debe ser anterior al actual');
  await vigilarEstacionBloqueada(c, config, {unit, from: current, to, auth, operation, forzar});
  await eventoUnidad(c, config, unit, {type: 'regreso', fromNode: current.ordinal, fromStation: current.station_id, toNode: to.ordinal, toStation: to.station_id,
    returnType: tipo, cause: causa, note: nota, actor: auth.user_id, operation});
  let rework = null;
  if (tipo === 'retrabajo') {
    // Origen y vínculos del retrabajo: los del comando de Calidad si existen; si no, regreso desde el tablero.
    rework = (await c.query(`INSERT INTO reworks(laboratory_id,id,unit_id,order_id,nonconformity_id,origin,reason,station_id,assigned_staff_id,status,created_by,operation_id,started_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'en_proceso',$10,$11,clock_timestamp()) RETURNING id,code`,
      [config.labId, randomUUID(), unit.id, unit.order_id, retrabajo?.nonconformity_id ?? null, retrabajo?.origin ?? 'regreso-tablero', causa, to.station_id,
        retrabajo?.assigned_staff_id ?? null, auth.user_id, operation])).rows[0];
    await eventoUnidad(c, config, unit, {type: 'retrabajo_iniciado', toNode: to.ordinal, toStation: to.station_id, cause: causa, actor: auth.user_id, operation,
      data: {rework_id: rework.id, code: rework.code}});
  }
  await colocar(c, config, unit, to, {actor: auth.user_id, operation, quality: 'pendiente'});
  // AUD-104: las partidas que quedaban (solo de envíos abiertos: rechazarSiLogistica ya descartó las demás) salen con el motivo del
  // regreso, entero (la causa cabe en los 500 caracteres de la partida); la custodia del bulto dice además a dónde regresó.
  const retiradas = await retirarDeEnvios(c, config, partidas, {motivo: causa, detalle: p => `${p.code} · regresada a ${to.station_label}: ${causa}`,
    actor: auth.user_id, operation});
  await eventoOrden(c, config, {orderId: unit.order_id, actor: auth.user_id, type: 'up_regresada', title: `${unit.code} regresada a ${to.station_label}`,
    detail: causa, stationId: to.station_id, unitId: unit.id, data: {tipo}});
  if (retiradas.length) {
    await eventoOrden(c, config, {orderId: unit.order_id, actor: auth.user_id, type: 'logistica_retirada',
      title: `${unit.code} retirada de ${retiradas.map(r => r.shipment).join(', ')}`.slice(0, 200), detail: causa, unitId: unit.id});
  }
  return {from: current, to, rework, shipments: retiradas};
}

export async function iniciarUnidad(c, config, {unit, auth, operation}) {
  if (unit.started_at) fail(409, 'YA_INICIADA', 'la unidad ya se inició en esta estación');
  await c.query('UPDATE production_units SET started_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, unit.id]);
  await eventoUnidad(c, config, unit, {type: 'inicio', fromNode: unit.node_ordinal, fromStation: unit.station_id, actor: auth.user_id, operation});
}

// Espera (194): detiene la UP donde está, con motivo; liberar la deja seguir igual. Ninguna de las dos mueve la UP ni cambia su
// inspección; la historia guarda el motivo en cause.
export async function ponerEnEspera(c, config, {unit, auth, operation, motivo}) {
  if (unit.on_hold_at) fail(409, 'YA_EN_ESPERA', `la unidad ${unit.code} ya está en espera`);
  await c.query(`UPDATE production_units SET on_hold_at=clock_timestamp(),on_hold_by=$3,hold_reason=$4,hold_operation_id=$5,revision=revision+1
    WHERE laboratory_id=$1 AND id=$2`, [config.labId, unit.id, auth.user_id, motivo, operation]);
  await eventoUnidad(c, config, unit, {type: 'espera_iniciada', fromNode: unit.node_ordinal, fromStation: unit.station_id, cause: motivo, actor: auth.user_id, operation});
}

export async function liberarEspera(c, config, {unit, auth, operation, nota = null}) {
  if (!unit.on_hold_at) fail(409, 'SIN_ESPERA', `la unidad ${unit.code} no está en espera`);
  await c.query(`UPDATE production_units SET on_hold_at=NULL,on_hold_by=NULL,hold_reason=NULL,hold_operation_id=NULL,revision=revision+1
    WHERE laboratory_id=$1 AND id=$2`, [config.labId, unit.id]);
  await eventoUnidad(c, config, unit, {type: 'espera_liberada', fromNode: unit.node_ordinal, fromStation: unit.station_id, cause: unit.hold_reason, note: nota,
    actor: auth.user_id, operation});
}

// Incorpora trabajos revisados conformes: una UP por trabajo, en el primer nodo de la versión publicada de su ruta.
export async function incorporarTrabajos(c, config, {orderId, auth, operation, works}) {
  const created = [];
  for (const w of works) {
    const route = (await c.query(`SELECT r.id,r.code,r.line_id,v.version FROM production_routes r JOIN route_versions v ON (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)
      WHERE r.laboratory_id=$1 AND r.id=$2 AND r.active AND v.status='publicada'`, [config.labId, w.route_id])).rows[0];
    if (!route) {
      // R-177: el rechazo nombra el concepto sin ruta publicada, no solo la posición del trabajo.
      const concept = w.catalog_item_id ? (await c.query('SELECT display_name FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2 ORDER BY version DESC LIMIT 1', [config.labId, w.catalog_item_id])).rows[0]?.display_name : null;
      fail(409, 'RUTA_NO_PUBLICADA', `el trabajo ${w.position}${concept ? ` («${concept}»)` : ''} no tiene una ruta publicada activa`);
    }
    const nodes = await nodosRuta(c, config, route.id, route.version);
    if (!nodes.length) fail(409, 'RUTA_VACIA', `la ruta ${route.code} no tiene nodos`);
    const first = nodes[0];
    const unit = (await c.query(`INSERT INTO production_units(laboratory_id,id,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,entered_at,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp(),$10) RETURNING id,code,order_id`,
      [config.labId, randomUUID(), orderId, w.work_id, route.line_id, route.id, route.version, first.ordinal, first.station_id, auth.user_id])).rows[0];
    await eventoUnidad(c, config, unit, {type: 'creada', toNode: first.ordinal, toStation: first.station_id, actor: auth.user_id, operation,
      data: {route: route.code, version: String(route.version), work_id: w.work_id}});
    await eventoUnidad(c, config, unit, {type: 'entrada', toNode: first.ordinal, toStation: first.station_id, actor: auth.user_id, operation});
    created.push({unit_id: unit.id, code: unit.code, work_id: w.work_id, route_code: route.code, station: first.station_code});
  }
  return created;
}

// Entrega explícita de unidades listas (liberadas por Calidad y en Entrega). Si quedan todas entregadas y la orden
// está incorporada por completo, la orden queda entregada.
export async function entregarUnidades(c, config, {orderId, auth, operation, unitIds, recibe, evidencia, motivoPruebas = null, origen = 'tablero'}) {
  const units = (await c.query(`SELECT id,code,order_id,work_id,status,station_id,node_ordinal,on_hold_at FROM production_units WHERE laboratory_id=$1 AND order_id=$2
    AND ($3::uuid[] IS NULL OR id=ANY($3::uuid[])) ORDER BY unit_number FOR UPDATE`, [config.labId, orderId, unitIds ?? null])).rows;
  const listas = units.filter(u => u.status === 'lista');
  if (!listas.length) fail(409, 'SIN_UNIDADES_LISTAS', 'no hay unidades liberadas en Entrega');
  if (unitIds && listas.length !== unitIds.length) fail(409, 'UNIDAD_NO_LISTA', 'todas las unidades indicadas deben estar listas');
  const enEspera = listas.filter(u => u.on_hold_at);
  if (enEspera.length) fail(409, 'UNIDAD_EN_ESPERA', `${enEspera.map(u => u.code).join(', ')} está en espera: libera la espera primero`);
  await confirmarPruebasAbiertas(c,config,{units:listas,reason:motivoPruebas,auth,operation,action:'Entregar'});
  const deliveryId = randomUUID();
  await c.query(`INSERT INTO order_deliveries(laboratory_id,id,order_id,delivered_at,received_by,evidence,source,actor_id,operation_id)
    VALUES($1,$2,$3,clock_timestamp(),$4,$5,$6,$7,$8)`, [config.labId, deliveryId, orderId, recibe, evidencia ?? null, origen, auth.user_id, operation]);
  for (const u of listas) {
    await c.query('INSERT INTO order_delivery_units(laboratory_id,delivery_id,unit_id) VALUES($1,$2,$3)', [config.labId, deliveryId, u.id]);
    await c.query(`UPDATE production_units SET status='entregada',delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, u.id]);
    await eventoUnidad(c, config, {id: u.id}, {type: 'entregada', fromNode: u.node_ordinal, fromStation: u.station_id, actor: auth.user_id, operation,
      data: {delivery_id: deliveryId, received_by: recibe}});
  }
  // DEF-INV-03: entregado un trabajo (todas sus UP), su reserva pendiente ya no protege nada: se cancela con su acción
  // registrada y deja de contar como compromiso. Orden de bloqueo: UP → claves de inventario → reservas.
  const entregados = (await c.query(`SELECT pu.work_id FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.order_id=$2 GROUP BY pu.work_id
    HAVING bool_and(pu.status='entregada') AND bool_or(pu.id=ANY($3::uuid[]))`, [config.labId, orderId, listas.map(u => u.id)])).rows.map(r => r.work_id);
  let liberadas = 0;
  if (entregados.length) {
    const claves = (await c.query(`SELECT DISTINCT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[])
      AND status IN ('reservada','faltante')`, [config.labId, entregados])).rows;
    await bloquearClaves(c, config, claves);
    const abiertas = (await c.query(`SELECT r.id,r.status,w.position FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
      WHERE r.laboratory_id=$1 AND r.work_id=ANY($2::uuid[]) AND r.status IN ('reservada','faltante') ORDER BY r.id FOR UPDATE OF r`, [config.labId, entregados])).rows;
    for (const r of abiertas) {
      await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
      await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
        VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7)`, [config.labId, randomUUID(), r.id, r.status,
        `Entrega del trabajo ${r.position}: lo pendiente de la reserva ya no tiene objeto`, auth.user_id, operation]);
    }
    liberadas = abiertas.length;
    // 040: lo que sigue asignado en la custodia de producción de un trabajo entregado queda a la vista de Almacén
    // (Inventarios → Material entregado) para devolverlo, declararlo consumido o perdido; no se resuelve solo.
    const sobrante = (await c.query(`SELECT w.position,s.code AS sku_code,k.unit,sum(k.assigned)::numeric(14,4)::text AS q FROM inventory_delivery_custody k
      JOIN works w ON (w.laboratory_id,w.id)=(k.laboratory_id,k.work_id) JOIN skus s ON (s.laboratory_id,s.id)=(k.laboratory_id,k.sku_id)
      WHERE k.laboratory_id=$1 AND k.work_id=ANY($2::uuid[]) AND k.assigned>0 GROUP BY w.position,s.code,k.unit ORDER BY w.position,s.code`,
    [config.labId, entregados])).rows;
    if (sobrante.length) {
      await notify(c, config, {kind: 'inventario.custodia_sobrante', module: 'inventarios', title: 'Material en custodia de un trabajo entregado',
        body: sobrante.map(x => `trabajo ${x.position}: ${x.q} ${x.unit} de ${x.sku_code}`).join(' · ').slice(0, 200), entity: 'orden', entityId: orderId,
        audience: 'inventario.surtir'});
    }
  }
  const agg = (await c.query(`SELECT oa.incorporation_status,count(pu.*) FILTER (WHERE pu.status<>'entregada')::int AS pendientes
    FROM order_admin oa LEFT JOIN production_units pu ON (pu.laboratory_id,pu.order_id)=(oa.laboratory_id,oa.order_id)
    WHERE oa.laboratory_id=$1 AND oa.order_id=$2 GROUP BY oa.incorporation_status`, [config.labId, orderId])).rows[0];
  const completa = agg.incorporation_status === 'incorporada' && agg.pendientes === 0;
  if (completa) await c.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2', [config.labId, orderId]);
  await eventoOrden(c, config, {orderId, actor: auth.user_id, type: completa ? 'orden_entregada' : 'entrega_parcial',
    title: completa ? 'Orden entregada' : `Entrega parcial (${listas.length} unidad${listas.length === 1 ? '' : 'es'})`, detail: `Recibe: ${recibe}`,
    data: {delivery_id: deliveryId, units: listas.map(u => u.code), reservations_released: liberadas}});
  return {delivery_id: deliveryId, units: listas.map(u => u.code), order_delivered: completa, reservations_released: liberadas};
}

// D27, opción 1 (David, 2026-10-05; migración 052): al cancelar una orden en producción, sus unidades en flujo o listas pasan a
// «cancelada» y salen del tablero, de Calidad y de Logística; conservan su historia y las entregadas no se tocan. El destajo de
// los pasos hechos no cambia (se paga normal). Antes de cancelar:
//  · una unidad en un envío en ruta o en un bulto sellado no se cancela: Logística la retira primero (o la entrega);
//  · de un envío abierto la partida sale con su motivo (y su evento de custodia si estaba en un bulto abierto).
// Después se cancelan sus retrabajos abiertos. Orden de bloqueo de Logística: envíos → order_admin → unidades. H-43 (auditoría del
// 2026-10-06): quien llama bloquea los envíos de la orden (bloquearEnviosDe) antes que la orden, y las partidas, los envíos y los
// bultos se leen aquí después de bloquear las unidades; antes se leían sin bloqueo y se decidía con lo de un instante antes (una
// partida recién creada o un bulto recién sellado).
// R-192 (DEC-CAP-37, David, 2026-10-04): una orden «Terminada» (incorporada y sin unidades en flujo: todas listas o
// entregadas) ya no se cancela; D27 aplica mientras la orden está en producción. AUD-04: tampoco si llegó alguna vez a Terminada
// (lo rechaza quien llama, con la marca de la 072, y lo repite la base).
export async function cancelarUnidadesDeOrden(c, config, {orderId, folio, reason, auth, key, incorporada, enviosBloqueados = new Set()}) {
  const unidades = (await c.query(`SELECT pu.id,pu.code,pu.status,pu.node_ordinal,pu.station_id,s.code AS station_code,s.label AS station_label,s.kind AS station_kind
    FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
    WHERE pu.laboratory_id=$1 AND pu.order_id=$2 AND pu.status IN ('en_flujo','lista') ORDER BY pu.unit_number FOR UPDATE OF pu`, [config.labId, orderId])).rows;
  // Con las unidades bloqueadas: ninguna puede pasar a lista mientras se decide.
  if (incorporada && unidades.length && !unidades.some(u => u.status === 'en_flujo')) {
    fail(409, 'ORDEN_TERMINADA', `la orden ${folio} está terminada (sus unidades están listas o entregadas): ya no se cancela`);
  }
  const partidas = await partidasConBloqueo(c, config, {orderId, bloqueados: enviosBloqueados});
  rechazarSiLogistica(partidas, {enRuta: 'Logística la entrega o la regresa antes de cancelar la orden',
    sellado: 'Logística lo reabre o retira la unidad antes de cancelar'});
  // R-220: la unidad, el envío y el retrabajo identifican la orden por sus llaves;
  // el motivo íntegro cabe en sus columnas de 500 sin añadirle prefijos.
  const motivo = reason;
  const retiradas = (await retirarDeEnvios(c, config, partidas, {motivo, detalle: () => motivo, preservarDetalle: true, actor: auth.user_id, operation: key}))
    .map(({unit, shipment}) => ({unit, shipment}));
  for (const u of unidades) {
    await c.query(`UPDATE production_units SET status='cancelada',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason=$4,cancel_operation_id=$5,revision=revision+1
      WHERE laboratory_id=$1 AND id=$2`, [config.labId, u.id, auth.user_id, reason, key]);
    await eventoUnidad(c, config, u, {type: 'cancelada', fromNode: u.node_ordinal, fromStation: u.station_id, cause: motivo, actor: auth.user_id, operation: key,
      data: {status: u.status, station: u.station_code}});
  }
  const retrabajos = unidades.length ? (await c.query(`UPDATE reworks SET status='cancelado',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason=$4,revision=revision+1
    WHERE laboratory_id=$1 AND unit_id=ANY($2::uuid[]) AND status IN ('pendiente','en_proceso') RETURNING code`, [config.labId, unidades.map(u => u.id), auth.user_id, motivo])).rows
    .map(r => r.code) : [];
  return {
    units: unidades.map(u => ({code: u.code, status: u.status, station: u.station_label, station_kind: u.station_kind})),
    reworks: retrabajos.sort(),
    shipments: retiradas,
  };
}

// R-195: cancela únicamente las UP del trabajo indicado. El llamador bloquea antes sus envíos;
// la transacción registra también cancelacion_trabajo y corta la vigencia de ese trabajo.
export async function cancelarUnidadesDeTrabajo(c, config, {orderId, workId, reason, auth, key, enviosBloqueados = new Set()}) {
  const unidades = (await c.query(`SELECT pu.id,pu.code,pu.status,pu.node_ordinal,pu.station_id,s.code AS station_code,s.label AS station_label,s.kind AS station_kind
    FROM production_units pu JOIN stations s ON(s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
    WHERE pu.laboratory_id=$1 AND pu.order_id=$2 AND pu.work_id=$3 ORDER BY pu.unit_number FOR UPDATE OF pu`,
  [config.labId, orderId, workId])).rows;
  if (!unidades.length || unidades.some(u => !['en_flujo','lista'].includes(u.status))) fail(409, 'TRANSICION_INVALIDA', 'el trabajo requiere una UP activa que no haya sido entregada');
  const partidas = await partidasConBloqueo(c, config, {unitIds: unidades.map(u => u.id), bloqueados: enviosBloqueados});
  rechazarSiLogistica(partidas, {enRuta: 'Logística la entrega o la regresa antes de cancelar el trabajo', sellado: 'Logística lo reabre o retira la unidad antes de cancelar'});
  const retiradas = await retirarDeEnvios(c, config, partidas, {motivo: reason, detalle: () => reason, preservarDetalle: true, actor: auth.user_id, operation: key});
  for (const u of unidades) {
    await c.query(`UPDATE production_units SET status='cancelada',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason=$4,cancel_operation_id=$5,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
      [config.labId, u.id, auth.user_id, reason, key]);
    await eventoUnidad(c, config, u, {type: 'cancelada', fromNode: u.node_ordinal, fromStation: u.station_id, cause: reason, actor: auth.user_id, operation: key,
      data: {status: u.status, station: u.station_code}});
  }
  const retrabajos = (await c.query(`UPDATE reworks SET status='cancelado',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason=$4,revision=revision+1
    WHERE laboratory_id=$1 AND unit_id=ANY($2::uuid[]) AND status IN('pendiente','en_proceso') RETURNING code`,
  [config.labId, unidades.map(u => u.id), auth.user_id, reason])).rows.map(r => r.code);
  return {units: unidades.map(u => ({code: u.code, status: u.status})), reworks: retrabajos, shipments: retiradas};
}
