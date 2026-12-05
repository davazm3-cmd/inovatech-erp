import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';

// Módulo Equipos (027) contra PostgreSQL real: catálogo con baja lógica, planes preventivos, órdenes con cierre con
// evidencia, costos append-only con anulación, uso, bloqueos con UP afectadas, alertas con avisos deduplicados, vida útil,
// financiero (solo con permiso económico) e historial append-only. Cada prueba crea sus propios equipos (código único).
let app, http;
const S = {};
const lab = config.labId;
const sufijo = () => randomUUID().slice(0, 6).toUpperCase();
const PDF = Buffer.from('%PDF-1.4\n% evidencia de prueba SINTETICA\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1');
const ids = {};

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'tecnico', 'almacen', 'finanzas', 'lectura', 'recepcion', 'coordinador']) S[u] = await sesion(u);
  const q = async (sql, args = []) => (await owner.query(sql, args)).rows;
  ids.today = (await q('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone]))[0].d;
  for (const r of await q('SELECT code,id FROM stations WHERE laboratory_id=$1', [lab])) ids[`st_${r.code}`] = r.id;
  for (const r of await q('SELECT code,id FROM sites WHERE laboratory_id=$1', [lab])) ids[`site_${r.code}`] = r.id;
  for (const r of await q('SELECT employee_code,id FROM staff_members WHERE laboratory_id=$1', [lab])) ids[r.employee_code] = r.id;
});
after(async () => {await app.close(); await owner.end();});

const dia = async (offset) => (await owner.query('SELECT ($1::date+$2::int)::text AS d', [ids.today, offset])).rows[0].d;
async function equipo(id, who = S.admin) {
  const r = await http.get(who, `/api/v1/equipos/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.item;
}
async function crearEquipo(extra = {}, who = S.admin) {
  const code = `TST-${sufijo()}`;
  const r = await http.post(who, '/api/v1/equipos', {code, name: `Equipo de prueba ${code} · SINTÉTICO`, type_code: 'fresadora', station_id: ids.st_produccion,
    site_id: ids.site_norte, responsible_staff_id: ids['MTO-01'], ...extra});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.equipment_id, code};
}
async function evidencia(ot, who = S.admin) {
  const r = await http.raw(who, {method: 'POST', url: `/api/v1/archivos?entidad=equipo_ot&id=${ot}&nombre=evidencia-prueba.pdf&visibilidad=interna&categoria=evidencia`,
    payload: PDF, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
}
async function orden(id, who = S.admin) {
  const r = await http.get(who, '/api/v1/equipos/ordenes?estado=todas');
  return r.body.items.find(w => w.id === id);
}

test('lectura: 403 sin permiso de Equipos, economía solo con permiso de Finanzas, 400/404', async () => {
  for (const p of ['/api/v1/equipos', '/api/v1/equipos/alertas', '/api/v1/equipos/historial', '/api/v1/equipos/bloqueos', '/api/v1/equipos/catalogos']) {
    assert.equal((await http.get(S.recepcion, p)).status, 403, p);
  }
  const tec = await http.get(S.tecnico, '/api/v1/equipos');
  assert.equal(tec.status, 200);
  assert.equal(tec.body.economy_visible, false);
  assert.ok(tec.body.items.length >= 8 && tec.body.items.every(i => !('acquisition_cost' in i)));
  const dir = await http.get(S.lectura, '/api/v1/equipos');
  assert.equal(dir.body.economy_visible, true);
  assert.ok(dir.body.items.some(i => i.acquisition_cost !== null));
  // Estado DERIVADO: la proyección del API coincide, equipo por equipo, con los hechos de la base (bloqueo vigente,
  // falla abierta, orden en proceso, baja lógica). No depende del estado de la semilla.
  const hechos = (await owner.query(`SELECT e.code,CASE WHEN e.retired_at IS NOT NULL THEN 'retirado'
    WHEN EXISTS(SELECT 1 FROM equipment_blocks b WHERE b.equipment_id=e.id AND b.released_at IS NULL AND b.starts_at<=now() AND (b.ends_at IS NULL OR b.ends_at>now())) THEN 'bloqueado'
    WHEN EXISTS(SELECT 1 FROM equipment_work_orders w WHERE w.equipment_id=e.id AND w.kind='correctivo' AND w.origin='falla' AND w.status IN ('abierta','en_proceso')) THEN 'fallando'
    WHEN EXISTS(SELECT 1 FROM equipment_work_orders w WHERE w.equipment_id=e.id AND w.status='en_proceso') THEN 'mantenimiento' ELSE 'disponible' END AS status
    FROM equipment e WHERE e.laboratory_id=$1`, [lab])).rows;
  assert.deepEqual(Object.fromEntries(dir.body.items.map(i => [i.code, i.status])), Object.fromEntries(hechos.map(h => [h.code, h.status])));
  assert.equal((await http.get(S.tecnico, '/api/v1/equipos/financiero')).status, 403);
  assert.equal((await http.get(S.lectura, '/api/v1/equipos/financiero')).status, 200);
  assert.equal((await http.get(S.admin, `/api/v1/equipos/${randomUUID()}`)).status, 404);
  assert.equal((await http.get(S.admin, '/api/v1/equipos/no-es-uuid')).status, 400);
  assert.equal((await http.get(S.recepcion, '/api/v1/equipos/no-es-uuid')).status, 403, '403 antes que 400');
  const vu = await http.get(S.tecnico, '/api/v1/equipos/vida-util');
  assert.ok(vu.body.items.length > 0 && vu.body.items.every(v => !('acquisition_cost' in v) && !('reserva_mensual_estimada' in v)));
});

test('catálogo: alta idempotente, validaciones, edición con revisión, economía y baja lógica', async () => {
  const code = `TST-${sufijo()}`;
  const body = {code: code.toLowerCase(), name: `Fresadora de prueba ${code} · SINTÉTICA`, type_code: 'fresadora', station_id: ids.st_produccion, site_id: ids.site_norte,
    responsible_staff_id: ids['MTO-01'], brand: 'Marca de prueba', purchase_date: '2024-01-10', installation_date: '2024-01-20', warranty_end: '2099-01-10',
    acquisition_cost: '123456.78', useful_life_years: 8, location: ''};
  assert.equal((await http.post(S.tecnico, '/api/v1/equipos', body)).status, 403, 'tecnico solo lee');
  assert.equal((await http.post(S.recepcion, '/api/v1/equipos', body)).status, 403);
  assert.equal((await http.post(S.almacen, '/api/v1/equipos', body)).status, 403, 'importe sin permiso económico');
  assert.equal((await http.post(S.admin, '/api/v1/equipos', {...body, purchase_date: '2024-02-30'})).status, 400);
  assert.equal((await http.post(S.admin, '/api/v1/equipos', {...body, installation_date: '2023-01-01'})).status, 400, 'instalación anterior a la compra');
  const tipo = await http.post(S.admin, '/api/v1/equipos', {...body, type_code: 'inexistente'});
  assert.equal(tipo.status, 422);
  const r = await http.post(S.admin, '/api/v1/equipos', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.equipment_code, code, 'código normalizado a mayúsculas');
  const replay = await http.post(S.admin, '/api/v1/equipos', body, {key: r.key});
  assert.deepEqual(replay.body, r.body, 'misma clave y cuerpo reproducen el acuse');
  assert.equal((await http.post(S.admin, '/api/v1/equipos', {...body, name: 'Otro'}, {key: r.key})).body.code, 'OPERACION_REUTILIZADA');
  const dup = await http.post(S.admin, '/api/v1/equipos', {...body, name: 'Duplicado'});
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'CODIGO_DUPLICADO');
  const id = r.body.equipment_id;
  const fila = (await owner.query('SELECT code,acquisition_cost::text AS cost,location,station_id,revision::text AS rev FROM equipment WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0];
  assert.deepEqual(fila, {code, cost: '123456.78', location: null, station_id: ids.st_produccion, rev: '1'});
  let e = await equipo(id);
  assert.equal(e.status, 'disponible');
  assert.equal(e.warranty_status, 'vigente');
  assert.equal(e.station_code, 'produccion');

  // Edición: revisión optimista; almacén gestiona equipos pero no puede tocar importes.
  const edit = {...body, code, name: `${body.name} (editado)`, station_id: ids.st_acabado, model: null, serial_number: null, supplier: null, notes: null, expected_revision: '1'};
  delete edit.acquisition_cost;
  // Edición = reemplazo completo: un cuerpo parcial (que borraría campos por omisión) se rechaza.
  assert.equal((await http.post(S.admin, `/api/v1/equipos/${id}`, {code, name: 'Parcial', type_code: 'fresadora', expected_revision: '1'})).status, 400);
  assert.equal((await http.post(S.admin, `/api/v1/equipos/${id}`, {...edit, expected_revision: '7'})).body.code, 'REVISION_CAMBIO');
  assert.equal((await http.post(S.almacen, `/api/v1/equipos/${id}`, {...edit, acquisition_cost: '1.00'})).status, 403);
  const u = await http.post(S.almacen, `/api/v1/equipos/${id}`, edit);
  assert.equal(u.status, 200, JSON.stringify(u.body));
  assert.deepEqual(u.body.changed.sort(), ['name', 'station_id']);
  assert.equal(u.body.revision, '2');
  e = await equipo(id, S.lectura);
  assert.equal(e.station_code, 'acabado');
  assert.equal(e.acquisition_cost, '123456.78', 'el importe no cambió');
  const ev = (await owner.query("SELECT type,data FROM equipment_events WHERE laboratory_id=$1 AND equipment_id=$2 ORDER BY event_number", [lab, id])).rows;
  assert.deepEqual(ev.map(x => x.type), ['alta', 'edicion']);
  assert.ok(!JSON.stringify(ev).includes('123456'), 'el historial no guarda importes');

  // Baja lógica: con pendientes se rechaza; después de cancelar la orden procede; un equipo retirado no admite órdenes.
  const ot = await http.post(S.admin, `/api/v1/equipos/${id}/ordenes`, {kind: 'correctivo', title: 'Revisión de prueba'});
  assert.equal(ot.status, 201, JSON.stringify(ot.body));
  let baja = await http.post(S.admin, `/api/v1/equipos/${id}/baja`, {expected_revision: '2', reason: 'Fin de vida útil (prueba)'});
  assert.equal(baja.status, 409);
  assert.equal(baja.body.code, 'EQUIPO_CON_PENDIENTES');
  assert.equal((await http.post(S.admin, `/api/v1/equipos/ordenes/${ot.body.work_order_id}/cancelacion`, {expected_revision: '1', reason: 'Prueba cancelada'})).status, 200);
  baja = await http.post(S.admin, `/api/v1/equipos/${id}/baja`, {expected_revision: '2', reason: 'Fin de vida útil (prueba)'});
  assert.equal(baja.status, 200, JSON.stringify(baja.body));
  assert.equal((await equipo(id)).status, 'retirado');
  const nueva = await http.post(S.admin, `/api/v1/equipos/${id}/ordenes`, {kind: 'correctivo', title: 'No procede'});
  assert.equal(nueva.body.code, 'EQUIPO_RETIRADO');
  const re = await http.post(S.admin, `/api/v1/equipos/${id}/reactivacion`, {expected_revision: baja.body.revision, reason: 'Baja registrada por error (prueba)'});
  assert.equal(re.status, 200);
  assert.equal((await equipo(id)).status, 'disponible');
});

test('mantenimiento: plan preventivo, orden única por plan, cierre con evidencia y recálculo del próximo servicio', async () => {
  const {id} = await crearEquipo();
  const next = await dia(10);
  const planBody = {name: 'Preventivo de prueba', frequency_unit: 'meses', frequency_value: 3, cycles_threshold: 500, hours_threshold: '200',
    checklist: [{id: 'c1', label: 'Limpieza'}, {id: 'c2', label: 'Calibración'}], next_due_on: next};
  assert.equal((await http.post(S.tecnico, `/api/v1/equipos/${id}/planes`, planBody)).status, 403);
  const p = await http.post(S.admin, `/api/v1/equipos/${id}/planes`, planBody);
  assert.equal(p.status, 201, JSON.stringify(p.body));
  assert.equal((await http.post(S.admin, `/api/v1/equipos/${id}/planes`, planBody)).body.code, 'PLAN_DUPLICADO');
  const planId = p.body.plan_id;

  const ot = await http.post(S.almacen, `/api/v1/equipos/${id}/ordenes`, {kind: 'preventivo', plan_id: planId, title: 'Preventivo trimestral (prueba)', scheduled_for: next});
  assert.equal(ot.status, 201, JSON.stringify(ot.body));
  assert.match(ot.body.work_order_code, /^OTM-\d{4,}$/);
  const otro = await http.post(S.admin, `/api/v1/equipos/${id}/ordenes`, {kind: 'preventivo', plan_id: planId, title: 'Duplicada'});
  assert.equal(otro.status, 409);
  assert.equal(otro.body.code, 'ORDEN_ABIERTA_EXISTE');
  const otId = ot.body.work_order_id;

  assert.equal((await http.post(S.tecnico, `/api/v1/equipos/ordenes/${otId}/inicio`, {expected_revision: '1'})).status, 403);
  assert.equal((await http.post(S.admin, `/api/v1/equipos/ordenes/${otId}/inicio`, {expected_revision: '9'})).body.code, 'REVISION_CAMBIO');
  const ini = await http.post(S.almacen, `/api/v1/equipos/ordenes/${otId}/inicio`, {expected_revision: '1', assigned_staff_id: ids['MTO-01']});
  assert.equal(ini.status, 200, JSON.stringify(ini.body));
  assert.equal((await equipo(id)).status, 'mantenimiento');

  const cierre = {expected_revision: '2', resolution: 'Checklist completado (prueba)', checklist_results: [{id: 'c1', checked: true}, {id: 'c2', checked: false}],
    lineas: [{concept: 'refaccion', description: 'Filtro de prueba', quantity: '2', amount: '250.00'}, {concept: 'mano_obra', description: 'Técnico interno', amount: '100.00'}]};
  let r = await http.post(S.admin, `/api/v1/equipos/ordenes/${otId}/cierre`, cierre);
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'EVIDENCIA_REQUERIDA', 'la configuración exige evidencia adjunta');
  await evidencia(otId, S.almacen);
  r = await http.post(S.admin, `/api/v1/equipos/ordenes/${otId}/cierre`, {...cierre, checklist_results: [{id: 'zz', checked: true}]});
  assert.equal(r.status, 422, 'criterio ajeno al checklist de la orden');
  r = await http.post(S.almacen, `/api/v1/equipos/ordenes/${otId}/cierre`, cierre);
  assert.equal(r.status, 403, 'importes sin permiso económico');
  r = await http.post(S.admin, `/api/v1/equipos/ordenes/${otId}/cierre`, cierre);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const esperado = (await owner.query("SELECT (($1::date)+interval '3 months')::date::text AS d", [ids.today])).rows[0].d;
  assert.equal(r.body.next_due_on, esperado);
  const plan = (await owner.query('SELECT last_done_on::text AS last,next_due_on::text AS next FROM equipment_maintenance_plans WHERE laboratory_id=$1 AND id=$2', [lab, planId])).rows[0];
  assert.deepEqual(plan, {last: ids.today, next: esperado});
  assert.equal((await http.post(S.admin, `/api/v1/equipos/ordenes/${otId}/cierre`, {...cierre, expected_revision: r.body.revision})).body.code, 'TRANSICION_INVALIDA');
  assert.equal((await equipo(id)).status, 'disponible');
  // Uso del mismo día registrado DESPUÉS del servicio cuenta para el nuevo periodo del plan.
  assert.equal((await http.post(S.almacen, `/api/v1/equipos/${id}/uso`, {used_on: ids.today, cycles: 12})).status, 201);
  assert.equal((await http.get(S.tecnico, `/api/v1/equipos/planes?equipo_id=${id}`)).body.items[0].cycles_since, 12);
  // Proyección: el técnico ve la orden y sus piezas, sin importes; Dirección ve el total en numeric.
  const tec = await orden(otId, S.tecnico);
  assert.equal(tec.status, 'cerrada');
  assert.equal(tec.evidence_count, 1);
  assert.ok(tec.lines.length === 2 && tec.lines.every(l => !('amount' in l)) && !('total_cost' in tec));
  assert.equal((await orden(otId, S.lectura)).total_cost, '350.00');
  const tipos = (await owner.query('SELECT type FROM equipment_events WHERE laboratory_id=$1 AND work_order_id=$2 ORDER BY event_number', [lab, otId])).rows.map(x => x.type);
  assert.deepEqual(tipos, ['orden_abierta', 'orden_iniciada', 'mantenimiento']);
  // Reprogramar exige motivo y fecha no pasada; deja historial.
  const plan2 = (await http.get(S.admin, `/api/v1/equipos/planes?equipo_id=${id}`)).body.items[0];
  assert.equal((await http.post(S.admin, `/api/v1/equipos/planes/${planId}`, {expected_revision: plan2.revision, name: 'Solo nombre', active: true})).status, 400, 'edición parcial del plan');
  assert.equal((await http.post(S.admin, `/api/v1/equipos/planes/${planId}/reprogramacion`, {expected_revision: plan2.revision, next_due_on: await dia(-1), reason: 'Atrasar'})).status, 422);
  const rp = await http.post(S.admin, `/api/v1/equipos/planes/${planId}/reprogramacion`, {expected_revision: plan2.revision, next_due_on: await dia(20), reason: 'Ajuste de calendario (prueba)'});
  assert.equal(rp.status, 200, JSON.stringify(rp.body));
  assert.equal(rp.body.next_due_on, await dia(20));
});

test('costos: Finanzas valora, la anulación es un contramovimiento único y los importes exigen permiso', async () => {
  const {id} = await crearEquipo();
  const ot = (await http.post(S.admin, `/api/v1/equipos/${id}/ordenes`, {kind: 'correctivo', title: 'Reparación de prueba'})).body.work_order_id;
  assert.equal((await http.post(S.tecnico, `/api/v1/equipos/ordenes/${ot}/costos`, {concept: 'refaccion', description: 'Pieza'})).status, 403);
  assert.equal((await http.post(S.finanzas, `/api/v1/equipos/ordenes/${ot}/costos`, {concept: 'refaccion', description: 'Pieza'})).status, 403, 'Finanzas solo valora');
  assert.equal((await http.post(S.almacen, `/api/v1/equipos/ordenes/${ot}/costos`, {concept: 'refaccion', description: 'Pieza', amount: '10.00'})).status, 403);
  assert.equal((await http.post(S.admin, `/api/v1/equipos/ordenes/${ot}/costos`, {concept: 'mano_obra', description: 'Sin importe'})).status, 400);
  const pieza = await http.post(S.almacen, `/api/v1/equipos/ordenes/${ot}/costos`, {concept: 'refaccion', description: 'Correa (prueba)', quantity: '1'});
  assert.equal(pieza.status, 201, JSON.stringify(pieza.body));
  // CX-06: «servicio externo» ya no es concepto de mantenimiento; la calibración del distribuidor o fabricante va como «otro».
  assert.equal((await http.post(S.finanzas, `/api/v1/equipos/ordenes/${ot}/costos`, {concept: 'servicio_externo', description: 'Servicio externo (prueba)', amount: '1200.50'})).status, 400);
  const valor = await http.post(S.finanzas, `/api/v1/equipos/ordenes/${ot}/costos`, {concept: 'otro', description: 'Calibración del distribuidor (prueba)', amount: '1200.50'});
  assert.equal(valor.status, 201, JSON.stringify(valor.body));
  assert.equal((await http.post(S.almacen, `/api/v1/equipos/ordenes/${ot}/costos/${valor.body.line_id}/anulacion`, {reason: 'x'})).status, 403);
  const anul = await http.post(S.finanzas, `/api/v1/equipos/ordenes/${ot}/costos/${valor.body.line_id}/anulacion`, {reason: 'Importe capturado por error (prueba)'});
  assert.equal(anul.status, 201, JSON.stringify(anul.body));
  assert.equal((await http.post(S.admin, `/api/v1/equipos/ordenes/${ot}/costos/${valor.body.line_id}/anulacion`, {reason: 'otra vez'})).body.code, 'LINEA_ANULADA');
  assert.equal((await http.post(S.admin, `/api/v1/equipos/ordenes/${ot}/costos/${anul.body.line_id}/anulacion`, {reason: 'anular anulación'})).body.code, 'LINEA_DE_ANULACION');
  const lineas = (await owner.query('SELECT amount::text AS a,reverses_line_id FROM equipment_work_order_lines WHERE laboratory_id=$1 AND work_order_id=$2 ORDER BY created_at,id', [lab, ot])).rows;
  assert.deepEqual(lineas.map(l => l.a).sort(), ['-1200.50', '1200.50', null].sort());
  const w = await orden(ot, S.lectura);
  assert.equal(w.total_cost, '0.00');
  assert.equal(w.lines_without_cost, 1);
  // Las líneas son inmutables en la base.
  await assert.rejects(owner.query('UPDATE equipment_work_order_lines SET description=$3 WHERE laboratory_id=$1 AND id=$2', [lab, pieza.body.line_id, 'x']));
});

test('falla crítica: bloqueo automático de la estación, UP afectadas desde la base, aviso y liberación al cerrar', async () => {
  const {id, code} = await crearEquipo({station_id: ids.st_produccion});
  const falla = {origin: 'falla', severity: 'alta', title: 'Husillo con vibración (prueba)', description: 'Detectado en fresado', reported_by_staff_id: ids['EMP-01']};
  assert.equal((await http.post(S.tecnico, `/api/v1/equipos/${id}/fallas`, falla)).status, 403);
  const r = await http.post(S.almacen, `/api/v1/equipos/${id}/fallas`, falla);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.block_code, /^BLQ-\d{3,}$/, 'configuración bloquear_en_falla_critica');
  assert.equal((await equipo(id)).status, 'bloqueado');
  const enEstacion = (await owner.query("SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1 AND station_id=$2 AND status<>'entregada'", [lab, ids.st_produccion])).rows[0].n;
  const bl = (await http.get(S.coordinador, `/api/v1/equipos/bloqueos?equipo_id=${id}`)).body;
  const b = bl.items.find(x => x.id === r.body.block_id);
  assert.equal(b.estado, 'activo');
  assert.equal(b.unidades_afectadas, enEstacion);
  assert.equal(b.unidades.length, enEstacion, 'coordinación (produccion.leer) ve el detalle de las UP');
  const avisos = (await owner.query("SELECT kind,severity,audience_permission FROM notifications WHERE laboratory_id=$1 AND entity='equipo' AND entity_id=$2 ORDER BY kind", [lab, id])).rows;
  // B3 (David, 2026-12-05): el bloqueo es crítico (rojo); la falla, aunque sea de severidad alta, es advertencia (naranja).
  assert.deepEqual(avisos, [{kind: 'equipos.bloqueo', severity: 'critica', audience_permission: 'equipos.leer'},
    {kind: 'equipos.falla', severity: 'advertencia', audience_permission: 'equipos.leer'}]);
  const visibles = (await http.get(S.tecnico, '/api/v1/avisos?tipo=equipos&limit=100')).body.items.filter(n => n.entity_id === id);
  assert.equal(visibles.length, 2, 'el técnico (equipos.leer) ve los avisos');
  const solape = await http.post(S.admin, `/api/v1/equipos/${id}/bloqueos`, {reason: 'Otro bloqueo'});
  assert.equal(solape.body.code, 'BLOQUEO_VIGENTE');
  // Un bloqueo PROGRAMADO (futuro, sin fin) no impide registrar otra falla crítica: no se duplica el bloqueo.
  const otro = await crearEquipo({station_id: ids.st_produccion});
  const manana = new Date(Date.now() + 86400000).toISOString();
  assert.equal((await http.post(S.admin, `/api/v1/equipos/${otro.id}/bloqueos`, {reason: 'Mantenimiento mayor programado (prueba)', starts_at: manana})).status, 201);
  const conProgramado = await http.post(S.admin, `/api/v1/equipos/${otro.id}/fallas`, {...falla, title: 'Falla con bloqueo programado (prueba)'});
  assert.equal(conProgramado.status, 201, JSON.stringify(conProgramado.body));
  assert.equal(conProgramado.body.block_code, null);
  assert.equal((await equipo(otro.id)).status, 'fallando', 'falla abierta sin bloqueo vigente (el programado aún no empieza)');
  assert.equal((await http.get(S.admin, `/api/v1/equipos/bloqueos?equipo_id=${otro.id}&estado=programado`)).body.items.length, 1);
  // Una falla de severidad media no bloquea; el equipo sigue «bloqueado» mientras el bloqueo esté vigente.
  const media = await http.post(S.admin, `/api/v1/equipos/${id}/fallas`, {origin: 'incidencia', severity: 'media', title: 'Ruido leve (prueba)'});
  assert.equal(media.status, 201);
  assert.equal(media.body.block_code, null);
  // Cerrar la orden correctiva con evidencia libera los bloqueos ligados.
  await evidencia(r.body.work_order_id);
  const cierre = await http.post(S.admin, `/api/v1/equipos/ordenes/${r.body.work_order_id}/cierre`, {expected_revision: '1', resolution: 'Rodamiento sustituido (prueba)',
    liberar_bloqueos: true, lineas: [{concept: 'refaccion', description: 'Rodamiento', quantity: '1'}]});
  assert.equal(cierre.status, 200, JSON.stringify(cierre.body));
  assert.equal(cierre.body.blocks_released, '1');
  // Queda una incidencia abierta (no es «falla» ni está en proceso): el equipo vuelve a estar disponible.
  assert.equal((await equipo(id)).status, 'disponible');
  const liberado = (await http.get(S.admin, `/api/v1/equipos/bloqueos?equipo_id=${id}`)).body.items.find(x => x.id === r.body.block_id);
  assert.equal(liberado.estado, 'liberado');
  assert.equal((await http.post(S.admin, `/api/v1/equipos/bloqueos/${r.body.block_id}/liberacion`, {expected_revision: liberado.revision, note: 'x'})).body.code, 'BLOQUEO_LIBERADO');
  // Bloqueo manual con vigencia: fin en el pasado → 422; vigente → UP afectadas; liberación explícita.
  assert.equal((await http.post(S.admin, `/api/v1/equipos/${id}/bloqueos`, {reason: 'Vencido', ends_at: '2000-01-01T00:00:00Z'})).status, 422);
  const fin = new Date(Date.now() + 3 * 3600000).toISOString();
  const man = await http.post(S.admin, `/api/v1/equipos/${id}/bloqueos`, {reason: `Ventana de calibración ${code}`, ends_at: fin});
  assert.equal(man.status, 201, JSON.stringify(man.body));
  assert.equal(man.body.unidades_afectadas, String(enEstacion));
  const lib = await http.post(S.admin, `/api/v1/equipos/bloqueos/${man.body.block_id}/liberacion`, {expected_revision: '1', note: 'Calibración terminada (prueba)'});
  assert.equal(lib.status, 200, JSON.stringify(lib.body));
  const tiposEv = (await owner.query('SELECT type FROM equipment_events WHERE laboratory_id=$1 AND equipment_id=$2 ORDER BY event_number', [lab, id])).rows.map(x => x.type);
  for (const t of ['falla', 'bloqueo', 'incidencia', 'reparacion', 'liberacion']) assert.ok(tiposEv.includes(t), t);
});

test('uso: registro manual, ajustes con motivo, aviso al cruzar el umbral y uso derivado de producción', async () => {
  const {id} = await crearEquipo();
  const p = await http.post(S.admin, `/api/v1/equipos/${id}/planes`, {name: 'Por ciclos', frequency_unit: 'semanas', frequency_value: 4, cycles_threshold: 100,
    checklist: [], next_due_on: await dia(60)});
  assert.equal(p.status, 201);
  assert.equal((await http.post(S.tecnico, `/api/v1/equipos/${id}/uso`, {used_on: ids.today, cycles: 5})).status, 403);
  assert.equal((await http.post(S.admin, `/api/v1/equipos/${id}/uso`, {used_on: ids.today, cycles: -5})).status, 400, 'registro negativo');
  assert.equal((await http.post(S.admin, `/api/v1/equipos/${id}/uso`, {kind: 'ajuste', used_on: ids.today, cycles: -5})).status, 400, 'ajuste sin motivo');
  assert.equal((await http.post(S.admin, `/api/v1/equipos/${id}/uso`, {used_on: ids.today, hours: '0'})).status, 400, 'sin horas ni ciclos');
  assert.equal((await http.post(S.admin, `/api/v1/equipos/${id}/uso`, {used_on: await dia(1), cycles: 1})).status, 422, 'fecha futura');
  let r = await http.post(S.almacen, `/api/v1/equipos/${id}/uso`, {used_on: ids.today, cycles: 90, hours: '3.5', operator_staff_id: ids['EMP-01']});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.avisos, '1', '90 % ≥ aviso configurado (85 %)');
  r = await http.post(S.almacen, `/api/v1/equipos/${id}/uso`, {used_on: ids.today, cycles: 5});
  assert.equal(r.body.avisos, '0', 'el mismo aviso no se repite');
  r = await http.post(S.almacen, `/api/v1/equipos/${id}/uso`, {used_on: ids.today, cycles: 10});
  assert.equal(r.body.avisos, '1', 'umbral alcanzado (105/100)');
  r = await http.post(S.admin, `/api/v1/equipos/${id}/uso`, {kind: 'ajuste', used_on: ids.today, cycles: -2, note: 'Contador corregido (prueba)'});
  assert.equal(r.status, 201);
  const fila = (await http.get(S.tecnico, '/api/v1/equipos/uso')).body.items.find(i => i.id === id);
  assert.equal(fila.cycles_total, 103);
  assert.equal(fila.hours_total, '3.50');
  assert.equal(fila.last_operator, 'Luis Méndez · SINTÉTICO');
  const salidas = (await owner.query("SELECT count(*)::int AS n FROM production_unit_events WHERE laboratory_id=$1 AND from_station_id=$2 AND type='salida'", [lab, ids.st_produccion])).rows[0].n;
  assert.equal(fila.salidas_total, salidas, 'trabajos de la estación derivados de production_unit_events');
  const kinds = (await owner.query("SELECT kind,severity FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind='equipos.uso_umbral' ORDER BY created_at", [lab, id])).rows;
  // B3 (David, 2026-12-05): la alerta alta de equipo es advertencia (naranja); el rojo queda para el bloqueo.
  assert.deepEqual(kinds.map(k => k.severity), ['advertencia', 'advertencia']);
  const planes = (await http.get(S.tecnico, `/api/v1/equipos/planes?equipo_id=${id}`)).body.items;
  assert.equal(planes[0].cycles_pct, 100);
  await assert.rejects(owner.query('DELETE FROM equipment_usage_records WHERE laboratory_id=$1 AND equipment_id=$2', [lab, id]), 'registro de uso append-only');
});

test('alertas: vencido y próximo derivados, avisos una sola vez con audiencia equipos.leer', async () => {
  const {id} = await crearEquipo({station_id: null});
  const venc = await http.post(S.admin, `/api/v1/equipos/${id}/planes`, {name: 'Vencido', frequency_unit: 'dias', frequency_value: 30, checklist: [], next_due_on: await dia(-2)});
  const prox = await http.post(S.admin, `/api/v1/equipos/${id}/planes`, {name: 'Próximo', frequency_unit: 'dias', frequency_value: 30, checklist: [], next_due_on: await dia(3)});
  const lejos = await http.post(S.admin, `/api/v1/equipos/${id}/planes`, {name: 'Lejano', frequency_unit: 'dias', frequency_value: 30, checklist: [], next_due_on: await dia(40)});
  assert.ok([venc, prox, lejos].every(x => x.status === 201));
  const al = (await http.get(S.tecnico, '/api/v1/equipos/alertas')).body.items.filter(a => a.equipment_id === id);
  assert.deepEqual(al.map(a => [a.origin, a.kind, a.level]).sort(), [['calendario', 'proximo', 'media'], ['calendario', 'vencido', 'alta']]);
  assert.ok(al.every(a => a.notified === false));
  assert.equal((await http.post(S.tecnico, '/api/v1/equipos/alertas/avisos', {})).status, 403);
  const r = await http.post(S.almacen, '/api/v1/equipos/alertas/avisos', {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(Number(r.body.nuevas) >= 2);
  const n = (await owner.query("SELECT kind,severity,audience_permission FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 ORDER BY kind", [lab, id])).rows;
  assert.deepEqual(n, [{kind: 'equipos.mantenimiento_proximo', severity: 'advertencia', audience_permission: 'equipos.leer'},
    {kind: 'equipos.mantenimiento_vencido', severity: 'advertencia', audience_permission: 'equipos.leer'}]);
  const otra = await http.post(S.almacen, '/api/v1/equipos/alertas/avisos', {});
  assert.equal(otra.body.nuevas, '0', 'deduplicado por clave de alerta');
  const notificadas = (await http.get(S.tecnico, '/api/v1/equipos/alertas')).body.items.filter(a => a.equipment_id === id);
  assert.ok(notificadas.length === 2 && notificadas.every(a => a.notified), JSON.stringify(notificadas));
  // Recepción no tiene equipos.leer: no ve estos avisos. Testigo positivo: el técnico (con equipos.leer) sí los ve por la
  // misma ruta, así que la ausencia en recepción no es una bandeja vacía por casualidad (recepción puede no tener avisos).
  const tec = await http.get(S.tecnico, '/api/v1/avisos?tipo=equipos&limit=100');
  assert.equal(tec.status, 200, JSON.stringify(tec.body));
  assert.equal(tec.body.items.filter(x => x.entity_id === id).length, 2, JSON.stringify(tec.body.items));
  const rec = await http.get(S.recepcion, '/api/v1/avisos?tipo=equipos&limit=100');
  assert.ok(rec.status === 200 && rec.body.items.every(x => x.entity_id !== id), JSON.stringify(rec.body));
  // Reprogramar el vencido lo saca de las alertas.
  const plan = (await http.get(S.admin, `/api/v1/equipos/planes?equipo_id=${id}`)).body.items.find(x => x.id === venc.body.plan_id);
  assert.equal(plan.calendar_status, 'vencido');
  await http.post(S.admin, `/api/v1/equipos/planes/${plan.id}/reprogramacion`, {expected_revision: plan.revision, next_due_on: await dia(25), reason: 'Servicio acordado con proveedor (prueba)'});
  const despues = (await http.get(S.admin, '/api/v1/equipos/alertas')).body.items.filter(a => a.equipment_id === id);
  assert.deepEqual(despues.map(a => a.kind), ['proximo']);
});

test('vida útil (estimación operativa) y financiero con costos reales', async () => {
  const {id} = await crearEquipo({purchase_date: '2020-01-15', useful_life_years: 10, acquisition_cost: '100000.00'});
  let vu = (await http.get(S.lectura, '/api/v1/equipos/vida-util')).body;
  let v = vu.items.find(x => x.id === id);
  assert.equal(v.life_source, 'equipo');
  const usados = (await owner.query("SELECT round(($1::date-'2020-01-15'::date)::numeric/365.25,1)::text AS y", [ids.today])).rows[0].y;
  assert.equal(v.years_used, usados);
  assert.equal(v.recommendation, Number(usados) * 10 >= 75 ? 'evaluar' : 'continuar');
  assert.equal(v.reserva_mensual_estimada, '833.33', '100000 / (10 × 12), estimación operativa');
  const e = await equipo(id);
  assert.equal((await http.post(S.tecnico, `/api/v1/equipos/${id}/vida-util`, {expected_revision: e.revision, wear_level: 'alto'})).status, 403);
  const r = await http.post(S.admin, `/api/v1/equipos/${id}/vida-util`, {expected_revision: e.revision, wear_level: 'alto', wear_note: 'Holgura en ejes (prueba)',
    replacement_target_date: await dia(180), replacement_note: 'Cotizar reposición (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  vu = (await http.get(S.tecnico, '/api/v1/equipos/vida-util')).body;
  v = vu.items.find(x => x.id === id);
  assert.equal(v.recommendation, 'evaluar');
  assert.ok(v.motivos.some(m => m.includes('Desgaste')));
  assert.equal(v.replacement_target_date, await dia(180));
  // Financiero: costos registrados por orden, totales en numeric.
  const ot = (await http.post(S.admin, `/api/v1/equipos/${id}/ordenes`, {kind: 'correctivo', title: 'Ajuste (prueba)'})).body.work_order_id;
  await http.post(S.admin, `/api/v1/equipos/ordenes/${ot}/costos`, {concept: 'refaccion', description: 'Pieza (prueba)', quantity: '1', amount: '0.10'});
  await http.post(S.admin, `/api/v1/equipos/ordenes/${ot}/costos`, {concept: 'otro', description: 'Traslado (prueba)', amount: '0.20'});
  const fin = (await http.get(S.lectura, '/api/v1/equipos/financiero')).body;
  const f = fin.items.find(x => x.id === id);
  assert.equal(f.costo_periodo, '0.30', 'suma exacta en numeric (sin flotantes)');
  assert.equal(f.correctivo_periodo, '0.30');
  const total = (await owner.query(`SELECT coalesce(sum(l.amount),0)::text AS t FROM equipment_work_order_lines l JOIN equipment_work_orders w ON (w.laboratory_id,w.id)=(l.laboratory_id,l.work_order_id)
    JOIN equipment e ON (e.laboratory_id,e.id)=(w.laboratory_id,w.equipment_id) WHERE l.laboratory_id=$1 AND e.retired_at IS NULL
    AND (l.created_at AT TIME ZONE $2)::date>($3::date-interval '12 months')::date`, [lab, config.laboratoryTimezone, ids.today])).rows[0].t;
  assert.equal(fin.totales.costo_periodo, total);
});

test('historial: append-only, filtros y cursor ligado a la consulta', async () => {
  const {id} = await crearEquipo();
  await http.post(S.admin, `/api/v1/equipos/${id}/fallas`, {origin: 'incidencia', severity: 'baja', title: 'Incidencia A (prueba)'});
  await http.post(S.admin, `/api/v1/equipos/${id}/fallas`, {origin: 'incidencia', severity: 'baja', title: 'Incidencia B (prueba)'});
  const p1 = await http.get(S.tecnico, `/api/v1/equipos/historial?equipo_id=${id}&limit=2`);
  assert.equal(p1.status, 200);
  assert.deepEqual(p1.body.items.map(x => x.title), ['Incidencia B (prueba)', 'Incidencia A (prueba)']);
  assert.ok(p1.body.next_cursor);
  const p2 = await http.get(S.tecnico, `/api/v1/equipos/historial?equipo_id=${id}&limit=2&cursor=${p1.body.next_cursor}`);
  assert.deepEqual(p2.body.items.map(x => x.type), ['alta']);
  const mal = await http.get(S.tecnico, `/api/v1/equipos/historial?tipo=falla&limit=2&cursor=${p1.body.next_cursor}`);
  assert.equal(mal.body.code, 'CURSOR_INCOMPATIBLE');
  const filtro = await http.get(S.tecnico, `/api/v1/equipos/historial?equipo_id=${id}&tipo=incidencia&estado=abierta&q=${encodeURIComponent('Incidencia A')}`);
  assert.deepEqual(filtro.body.items.map(x => [x.title, x.work_order_status]), [['Incidencia A (prueba)', 'abierta']]);
  await assert.rejects(owner.query('UPDATE equipment_events SET title=$3 WHERE laboratory_id=$1 AND equipment_id=$2', [lab, id, 'x']), 'historial inmutable');
  await assert.rejects(owner.query('DELETE FROM equipment_events WHERE laboratory_id=$1 AND equipment_id=$2', [lab, id]));
});

test('resumen (panel lateral): cifras derivadas coherentes con el catálogo, las alertas y la base; 403 sin Equipos', async () => {
  assert.equal((await http.get(S.recepcion, '/api/v1/equipos/resumen')).status, 403);
  const [r, list, al] = await Promise.all([http.get(S.tecnico, '/api/v1/equipos/resumen'), http.get(S.tecnico, '/api/v1/equipos'), http.get(S.tecnico, '/api/v1/equipos/alertas')]);
  assert.equal(r.status, 200);
  const m = r.body, items = list.body.items, alertas = al.body.items;
  const por = s => items.filter(i => i.status === s).length;
  assert.equal(m.registrados, items.length - por('retirado'));
  assert.equal(m.retirados, por('retirado'));
  assert.deepEqual([m.disponibles, m.en_mantenimiento, m.con_falla, m.bloqueados], [por('disponible'), por('mantenimiento'), por('fallando'), por('bloqueado')]);
  assert.equal(m.mttos_vencidos, alertas.filter(a => a.origin === 'calendario' && a.kind === 'vencido').length);
  assert.equal(m.mttos_proximos, alertas.filter(a => a.origin === 'calendario' && a.kind === 'proximo').length);
  assert.equal(m.alertas_criticas, alertas.filter(a => a.level === 'alta').length);
  assert.equal(m.alertas_total, alertas.length);
  assert.deepEqual(m.alertas_recientes.map(a => a.key), alertas.slice(0, 4).map(a => a.key));
  assert.equal(m.disponibilidad.disponibles, m.disponibles);
  const proximo = (await owner.query(`SELECT p.next_due_on::text AS d FROM equipment_maintenance_plans p JOIN equipment e ON (e.laboratory_id,e.id)=(p.laboratory_id,p.equipment_id)
    WHERE p.laboratory_id=$1 AND p.active AND e.retired_at IS NULL ORDER BY p.next_due_on LIMIT 1`, [lab])).rows[0].d;
  assert.equal(m.proximo_mantenimiento.next_due_on, proximo);
  const horas = (await owner.query(`SELECT coalesce(sum(r.hours),0)::text AS h FROM equipment_usage_records r JOIN equipment e ON (e.laboratory_id,e.id)=(r.laboratory_id,r.equipment_id)
    WHERE r.laboratory_id=$1 AND e.retired_at IS NULL AND e.type_code='compresor' AND r.used_on>$2::date-30`, [lab, ids.today])).rows[0].h;
  assert.equal(m.por_tipo.find(t => t.type_code === 'compresor').horas_30d, horas);
});

test('configuración: ámbitos equipos.* por el endpoint genérico (leer con equipos.leer; escribir con configurar), validados con su esquema', async () => {
  const lect = await http.get(S.tecnico, '/api/v1/configuracion/ajustes/equipos.mantenimiento');
  assert.equal(lect.status, 200);
  assert.equal(lect.body.puede_editar, false);
  assert.deepEqual(Object.keys(lect.body.payload).sort(), ['bloquear_en_falla_critica', 'dias_recordatorio', 'exigir_evidencia_cierre', 'recordatorio_activo', 'umbral_uso_aviso_pct']);
  assert.equal((await http.get(S.recepcion, '/api/v1/configuracion/ajustes/equipos.vida_util')).status, 403);
  const vida = await http.get(S.admin, '/api/v1/configuracion/ajustes/equipos.vida_util');
  assert.equal(vida.body.puede_editar, true);
  const payload = {...vida.body.payload};
  assert.equal((await http.post(S.tecnico, '/api/v1/configuracion/ajustes/equipos.vida_util', {expected_revision: vida.body.revision, payload, reason: 'x'})).status, 403);
  const malo = await http.post(S.admin, '/api/v1/configuracion/ajustes/equipos.vida_util', {expected_revision: vida.body.revision, payload: {...payload, metodo: 'acelerada'}, reason: 'Prueba'});
  assert.equal(malo.status, 422, 'el esquema estricto rechaza claves no definidas (p. ej. un método de depreciación)');
  const ok = await http.post(S.admin, '/api/v1/configuracion/ajustes/equipos.vida_util', {expected_revision: vida.body.revision, payload: {...payload, umbral_evaluar_pct: 80}, reason: 'Ajuste de prueba'});
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const vu = (await http.get(S.tecnico, '/api/v1/equipos/vida-util')).body;
  assert.equal(vu.config.umbral_evaluar_pct, 80, 'la vida útil usa la versión vigente');
  // Se deja como estaba (nueva versión con el valor anterior; el historial de versiones es inmutable).
  const back = await http.post(S.admin, '/api/v1/configuracion/ajustes/equipos.vida_util', {expected_revision: ok.body.revision, payload, reason: 'Restaurar valor de ejemplo'});
  assert.equal(back.status, 200);
});
