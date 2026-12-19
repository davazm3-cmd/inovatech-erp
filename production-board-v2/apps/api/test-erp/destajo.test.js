import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, pagosYCostos} from './helpers.js';
import {AMBITOS} from '../src/ajustes/destajo.js';
import {evaluar, conMontos, calcularPeriodo} from '../src/dominio/destajo.js';
import {runtimePrivilegeDrift} from '../src/database-identity.js';
import {poolRuntime} from '../src/conexiones.js';

// Destajo y nómina productiva sobre PostgreSQL real: materialización desde el tablero, registro y corrección con
// motivo, evidencia, cálculo trazable con configuración versionada, incidencias, frescura del cálculo, aprobación
// inmutable, pago manual y permisos por rol. Cada prueba crea sus órdenes; el periodo en curso es único por diseño,
// así que las pruebas de nómina lo llevan a un estado conocido antes de usarlo.
let app, http;
const S = {};
const staff = code => owner.query('SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code=$2', [config.labId, code]).then(r => r.rows[0].id);
const P = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'finanzas', 'recepcion', 'lectura']) S[u] = await sesion(u);
  for (const code of ['EMP-01', 'EMP-02', 'EMP-03', 'EMP-05', 'EMP-06', 'EMP-07']) P[code] = await staff(code);
  // DEC-5: en la semilla de desarrollo solo Recepción ve pagos. Estas pruebas de nómina usan Finanzas como si el administrador del laboratorio le
  // hubiera dado «Pagos y costos»; los valores de fábrica se prueban abajo y en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});
const CON_PAGOS = ['recepcion', 'finanzas'];

async function detalleOrden(id) {
  const r = await http.get(S.coordinador, `/api/v1/tablero/ordenes/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
// Orden nueva aprobada e incorporada: devuelve su UP (id y revisión).
async function unidadNueva({variant = 'Corona de zirconio · EJEMPLO', priority = 'normal', quantity = '1'} = {}) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant, quantity});
  const d = await detalleOrden(orderId);
  const q = await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority,
    committed_due_date: q.body.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const unit = (await detalleOrden(orderId)).units[0];
  return {orderId, unitId: unit.id, revision: unit.revision};
}
// Avanza la UP. Con participación la declara Coordinación (operar el flujo + destajo.registrar); sin ella, el técnico.
async function avanzar(u, participacion) {
  const quien = participacion ? S.coordinador : S.tecnico;
  const r = await http.post(quien, `/api/v1/produccion/unidades/${u.unitId}/avance`, {expected_revision: u.revision, ...(participacion ? {participacion} : {})});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  u.revision = r.body.revision;
  return r.body;
}
const detalleUnidad = async (u, who = S.recepcion) => {
  const r = await http.get(who, `/api/v1/destajo/unidades/${u.unitId}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const contenido = (extra = {}) => ({staff_id: P['EMP-01'], complejidad: null, evidencia: true, completitud: 'completa',
  tiempo_min: 30, marcas: [], motivo: 'Registro de prueba', ...extra});
async function guardarAjuste(scope, cambiar, motivo) {
  const cur = await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`);
  assert.equal(cur.status, 200);
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.body.revision, payload: cambiar(structuredClone(cur.body.payload)), reason: motivo});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur.body.payload;
}
const hoy = async () => (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
// Deja un periodo ABIERTO (el en curso, reabierto si estaba en revisión; o uno nuevo tras el último).
async function periodoAbierto() {
  let list = (await http.get(S.finanzas, '/api/v1/nomina/periodos')).body;
  let p = list.items.find(x => ['abierto', 'en_revision'].includes(x.estado));
  if (p?.estado === 'en_revision') {
    const r = await http.post(S.finanzas, `/api/v1/nomina/periodos/${p.id}/reapertura`, {expected_revision: p.revision, motivo: 'Preparación de la prueba'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  if (!p) {
    const desde = list.ultimo_hasta ? (await owner.query("SELECT ($1::date+1)::text AS d", [list.ultimo_hasta])).rows[0].d : await hoy();
    const hasta = (await owner.query('SELECT greatest($1::date+14,$2::date)::text AS d', [desde, await hoy()])).rows[0].d;
    const r = await http.post(S.finanzas, '/api/v1/nomina/periodos', {desde, hasta, etiqueta: 'Periodo de prueba'});
    assert.equal(r.status, 201, JSON.stringify(r.body));
  }
  list = (await http.get(S.finanzas, '/api/v1/nomina/periodos')).body;
  return list.items.find(x => x.estado === 'abierto');
}
const leerPeriodo = async (id, who = S.finanzas) => {
  const r = await http.get(who, `/api/v1/nomina/periodos/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

test('configuración versionada: esquemas, lectura enriquecida, escritura con permiso y validación', async () => {
  // La configuración sembrada (EJEMPLO) cumple los esquemas que valida el comando genérico.
  for (const scope of Object.keys(AMBITOS)) {
    const v = (await owner.query(`SELECT v.payload FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
      WHERE s.laboratory_id=$1 AND s.scope=$2`, [config.labId, scope])).rows[0];
    assert.ok(v, `semilla de ${scope}`);
    assert.ok(AMBITOS[scope].esquema.safeParse(v.payload).success, `esquema de ${scope}`);
  }
  let r = await http.get(S.admin, '/api/v1/destajo/configuracion');
  assert.equal(r.status, 200);
  assert.equal(r.body.ambitos['destajo.tarifas'].puede_editar, true, 'Administración configura las tarifas');
  assert.ok(r.body.ambitos['destajo.tarifas'].payload.tarifas.length >= 21);
  // DEC-5: Coordinación registra el destajo sin ver montos ni tarifas.
  assert.equal((await http.get(S.coordinador, '/api/v1/destajo/configuracion')).status, 403);
  assert.ok(r.body.catalogos.estaciones.some(s => s.code === 'diseno') && r.body.catalogos.lineas.some(l => l.code === 'implanto'));
  r = await http.get(S.finanzas, '/api/v1/destajo/configuracion');
  assert.equal(r.status, 200);
  assert.equal(r.body.ambitos['destajo.tarifas'].puede_editar, false);
  assert.equal(r.body.ambitos['nomina.politica'].puede_editar, true);
  // Recepción («Pagos y costos» en la semilla de desarrollo) lee las tarifas sin editarlas; el técnico no las lee.
  r = await http.get(S.recepcion, '/api/v1/destajo/configuracion');
  assert.deepEqual([r.status, r.body.ambitos['destajo.tarifas'].puede_editar], [200, false]);
  assert.equal((await http.get(S.tecnico, '/api/v1/destajo/configuracion')).status, 403);

  // Escritura genérica: Administración (destajo.configurar) sí; finanzas no; payload inválido 422; revisión vieja 409.
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/destajo.reglas_estacion')).body;
  r = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: cur.revision, payload: cur.payload, reason: 'prueba'});
  assert.equal(r.status, 403);
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: cur.revision, payload: {...cur.payload, tiempo_como_trabajo: true}, reason: 'prueba'});
  assert.equal(r.status, 422, 'el pago por minuto es decisión pendiente');
  const tarifas = (await http.get(S.admin, '/api/v1/configuracion/ajustes/destajo.tarifas')).body;
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/destajo.tarifas', {expected_revision: tarifas.revision,
    payload: {...tarifas.payload, tarifas: [...tarifas.payload.tarifas, tarifas.payload.tarifas[0]]}, reason: 'prueba'});
  assert.equal(r.status, 422, 'tarifa repetida');
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: '0', payload: cur.payload, reason: 'prueba'});
  assert.equal(r.status, 409);
  assert.equal((await http.post(S.coordinador, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: cur.revision, payload: cur.payload,
    reason: 'prueba'})).status, 403, 'DEC-5: Coordinación ya no configura el destajo');
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: cur.revision, payload: cur.payload, reason: 'Reconfirmación de prueba'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.revision, String(Number(cur.revision) + 1));
});

test('permisos de lectura por rol con los valores de fábrica de DEC-5 (el servidor responde 403 sin permiso); Administración trae «Pagos y costos» (David, 2026-12-18)', async () => {
  await pagosYCostos(http, S.admin, CON_PAGOS, false);
  // De fábrica nadie ve pagos, tampoco Recepción (David, 2026-12-08): sin el rol, 403 en destajo y nómina.
  assert.equal((await http.get(S.recepcion, '/api/v1/destajo/unidades')).status, 403, 'Recepción sin «Pagos y costos»');
  assert.equal((await http.get(S.recepcion, '/api/v1/nomina/periodos')).status, 403, 'Recepción sin «Pagos y costos»');
  // Con el rol que le da el administrador, Recepción ve pagos; Administración los trae de fábrica (David, 2026-12-18);
  // Coordinación registra el destajo sin montos.
  await pagosYCostos(http, S.admin, ['recepcion']);
  for (const who of ['recepcion', 'admin', 'coordinador']) assert.equal((await http.get(S[who], '/api/v1/destajo/unidades')).status, 200, who);
  for (const who of ['recepcion', 'admin']) assert.equal((await http.get(S[who], '/api/v1/destajo/unidades')).body.montos_visibles, true, who);
  for (const who of ['coordinador']) {
    const b = (await http.get(S[who], '/api/v1/destajo/unidades')).body;
    assert.equal(b.montos_visibles, false, who);
    assert.ok(b.items.length > 0 && b.items.every(x => x.destajo.estimado === null) && b.resumen.estimado_total === null, `${who} no ve montos`);
  }
  for (const who of ['tecnico', 'calidad', 'finanzas', 'lectura']) assert.equal((await http.get(S[who], '/api/v1/destajo/unidades')).status, 403, who);
  for (const who of ['recepcion', 'admin']) assert.equal((await http.get(S[who], '/api/v1/nomina/periodos')).status, 200, who);
  for (const who of ['finanzas', 'lectura', 'coordinador', 'tecnico', 'calidad']) {
    assert.equal((await http.get(S[who], '/api/v1/nomina/periodos')).status, 403, who);
    assert.equal((await http.get(S[who], '/api/v1/nomina/pagos')).status, 403, who);
  }
  const sinSesion = await app.inject({url: '/api/v1/destajo/unidades'});
  assert.equal(sinSesion.statusCode, 401);
  assert.equal((await http.get(S.coordinador, '/api/v1/destajo/unidades?filtro=otro')).status, 400);
  assert.equal((await http.get(S.coordinador, '/api/v1/destajo/unidades/00000000-0000-4000-8000-000000000000')).status, 404);
  // Dirección (sin «Pagos y costos») no crea periodos de nómina.
  const r = await http.post(S.lectura, '/api/v1/nomina/periodos', {desde: '2099-01-01', hasta: '2099-01-15', etiqueta: 'x'});
  assert.equal(r.status, 403);
  await pagosYCostos(http, S.admin, CON_PAGOS);
});

test('el avance del tablero materializa la participación de la visita; la inválida queda en cuarentena sin romper el avance', async () => {
  const u = await unidadNueva({quantity: '2'});
  await avanzar(u, {staff_id: P['EMP-01'], complejidad: 'alta', evidencia: true, completitud: 'completa', tiempo_min: 40});
  const row = (await owner.query(`SELECT p.origin,p.visit_number,p.priority,p.revision,v.units::text,v.collaborators,v.complexity,v.work_minutes,v.actor_id,e.type,e.from_node
    FROM piecework_participations p JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision)
    JOIN production_unit_events e ON (e.laboratory_id,e.id)=(p.laboratory_id,p.source_event_id) WHERE p.laboratory_id=$1 AND p.unit_id=$2`, [config.labId, u.unitId])).rows;
  assert.equal(row.length, 1);
  assert.deepEqual(row[0], {origin: 'tablero', visit_number: 1, priority: 'normal', revision: 1, units: '2.0000',
    // CX-08: sin responsable ni colaboradores; la lista queda vacía.
    collaborators: [], complexity: 'alta', work_minutes: 40, actor_id: S.coordinador.user, type: 'salida', from_node: 1});
  // Cálculo exacto (numeric): escaneo/fija 22 × 2 uds × 1.30 = 57.20 → 57 (redondeo «entero» de la semilla); una sola línea, sin reparto.
  let d = await detalleUnidad(u);
  const vis = d.visitas[0];
  assert.equal(vis.estacion.code, 'escaneo');
  assert.equal(vis.participacion.calculo.resultado, 'pagable');
  assert.equal(vis.participacion.calculo.monto_estacion, '57.2000');
  assert.deepEqual(vis.participacion.calculo.lineas.map(l => [l.porcentaje, l.bruto, l.monto]), [['100.0000', '57.2000', '57.0000']]);
  assert.equal(d.destajo.estimado, '57.0000');
  assert.equal(d.unidad.paciente, 'Paciente de prueba · SINTÉTICO');
  // Finanzas lee el destajo pero sin datos del paciente si no lee órdenes ni producción (aquí sí lee órdenes).
  assert.equal((await detalleUnidad(u, S.finanzas)).unidad.folio, d.unidad.folio);

  // Participación que pasa la validación del tablero pero la base la rechaza (CX-08: ya no hay colaboradores que la invaliden; se fuerza con una
  // restricción temporal de la base para ejercitar la cuarentena): el avance se registra y la participación queda en cuarentena.
  const ddl = await owner.connect();
  await ddl.query("SET lock_timeout='5s'");
  await ddl.query('ALTER TABLE piecework_participation_versions DROP CONSTRAINT IF EXISTS prueba_cuarentena');
  const antes = (await owner.query('SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind=$2', [config.labId, 'destajo.cuarentena'])).rows[0].n;
  try {
    await ddl.query('ALTER TABLE piecework_participation_versions ADD CONSTRAINT prueba_cuarentena CHECK (work_minutes IS DISTINCT FROM 7777)');
    await avanzar(u, {staff_id: P['EMP-01'], evidencia: true, completitud: 'completa', tiempo_min: 7777});
  } finally {
    await ddl.query('ALTER TABLE piecework_participation_versions DROP CONSTRAINT IF EXISTS prueba_cuarentena');
    await ddl.query('RESET lock_timeout');
    ddl.release();
  }
  d = await detalleUnidad(u);
  assert.equal(d.visitas.length, 2);
  assert.equal(d.visitas[1].participacion, null);
  assert.match(d.visitas[1].cuarentena, /prueba_cuarentena/);
  assert.equal(d.unidad.en_cuarentena, 1);
  const despues = (await owner.query('SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind=$2', [config.labId, 'destajo.cuarentena'])).rows[0].n;
  assert.equal(despues, antes + 1, 'aviso a destajo.registrar');
  // La visita en cuarentena se registra a mano y sale de la cuarentena.
  const r = await http.post(S.coordinador, '/api/v1/destajo/participaciones', {visita_id: d.visitas[1].visita_id, ...contenido({motivo: 'Corrige la participación rechazada del tablero'})});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  d = await detalleUnidad(u);
  assert.equal(d.unidad.en_cuarentena, 0);
  assert.equal(d.visitas[1].participacion.origen, 'registro');
});

test('CX-08: sin responsables ni colaboradores; el avance rechaza esas claves y el registro no guarda reparto', async () => {
  const u = await unidadNueva();
  for (const extra of [{colaboradores: []}, {colaboradores: [{staff_id: P['EMP-02'], porcentaje: '30'}]}, {responsable_staff_id: P['EMP-01']}]) {
    const r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${u.unitId}/avance`, {expected_revision: u.revision,
      participacion: {staff_id: P['EMP-01'], evidencia: true, completitud: 'completa', ...extra}});
    assert.equal(r.status, 400, JSON.stringify(r.body));
  }
  await avanzar(u, {staff_id: P['EMP-01'], evidencia: true, completitud: 'completa'});
  const v = (await owner.query(`SELECT v.collaborators FROM piecework_participation_versions v JOIN piecework_participations p ON (p.laboratory_id,p.id)=(v.laboratory_id,v.participation_id)
    WHERE p.laboratory_id=$1 AND p.unit_id=$2`, [config.labId, u.unitId])).rows;
  assert.deepEqual(v.map(x => x.collaborators), [[]]);
});

test('permiso: declarar la participación desde el avance exige destajo.registrar; sin él, 403 y ningún efecto', async () => {
  const u = await unidadNueva();
  // Huella de todo lo que un avance o una participación podrían escribir para esta UP y su orden.
  const huella = async () => (await owner.query(`SELECT pu.node_ordinal,pu.station_id,pu.revision::text AS revision,pu.status,
      (SELECT count(*)::int FROM production_unit_events e WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id) AS eventos_up,
      (SELECT count(*)::int FROM piecework_participations p WHERE p.laboratory_id=pu.laboratory_id AND p.unit_id=pu.id) AS participaciones,
      (SELECT count(*)::int FROM piecework_quarantine q WHERE q.laboratory_id=pu.laboratory_id AND q.unit_id=pu.id) AS cuarentena,
      (SELECT count(*)::int FROM inventory_consumptions ic WHERE ic.laboratory_id=pu.laboratory_id AND ic.production_unit_id=pu.id) AS consumos,
      (SELECT count(*)::int FROM business_events b WHERE b.laboratory_id=pu.laboratory_id AND b.order_id=pu.order_id) AS eventos_negocio,
      (SELECT count(*)::int FROM audit_entries a WHERE a.laboratory_id=pu.laboratory_id AND a.entity_id=pu.id) AS auditoria,
      (SELECT count(*)::int FROM notifications n WHERE n.laboratory_id=pu.laboratory_id AND n.kind='destajo.cuarentena') AS avisos_cuarentena
    FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.id=$2`, [config.labId, u.unitId])).rows[0];
  const operaciones = async key => (await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [config.labId, key])).rows[0].n;
  const antes = await huella();
  const valida = {staff_id: P['EMP-01'], evidencia: false, completitud: 'completa'};
  // El técnico opera el flujo pero no registra destajo: con participación válida o inválida, 403 y nada escrito
  // (ni avance, ni participación, ni cuarentena, ni eventos, ni registro de la operación).
  for (const participacion of [valida, {...valida, staff_id: P['EMP-07']}]) {
    const r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.unitId}/avance`, {expected_revision: u.revision, participacion});
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, 'NO_AUTORIZADO');
    assert.deepEqual(await huella(), antes, 'el rechazo no deja escrituras parciales');
    assert.equal(await operaciones(r.key), 0, 'ni siquiera el registro de la operación');
  }
  // Sin participación, el técnico conserva su avance autorizado: la visita queda «sin registro».
  const sin = await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.unitId}/avance`, {expected_revision: u.revision});
  assert.equal(sin.status, 200, JSON.stringify(sin.body));
  const tras = await huella();
  assert.ok(tras.node_ordinal > antes.node_ordinal && tras.eventos_up > antes.eventos_up);
  assert.equal(tras.participaciones, 0);
  const salida = (await owner.query(`SELECT data ? 'participacion' AS con FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='salida'
    ORDER BY seq DESC LIMIT 1`, [config.labId, u.unitId])).rows[0];
  assert.equal(salida.con, false);
  // Con destajo.registrar (Coordinación) la participación del avance se materializa, como antes.
  const con = await http.post(S.coordinador, `/api/v1/produccion/unidades/${u.unitId}/avance`, {expected_revision: sin.body.revision, participacion: valida});
  assert.equal(con.status, 200, JSON.stringify(con.body));
  assert.equal((await huella()).participaciones, 1);
  // Sin permiso de operar (Recepción) sigue siendo 403 por el permiso del comando.
  const rec = await http.post(S.recepcion, `/api/v1/produccion/unidades/${u.unitId}/avance`, {expected_revision: con.body.revision, participacion: valida});
  assert.equal(rec.status, 403);
});

test('registro posterior de una visita sin participación: validaciones, idempotencia y permisos', async () => {
  const u = await unidadNueva({priority: 'alta'});
  await avanzar(u);
  let d = await detalleUnidad(u);
  const visita = d.visitas[0];
  assert.equal(visita.participacion, null);
  assert.equal(d.unidad.visitas_sin_registro, 1);
  const url = '/api/v1/destajo/participaciones';
  for (const who of ['tecnico', 'finanzas', 'lectura', 'recepcion']) assert.equal((await http.post(S[who], url, {visita_id: visita.visita_id, ...contenido()})).status, 403, who);
  // Visita inexistente, evento que no es salida, persona inactiva, claves retiradas y duplicados.
  assert.equal((await http.post(S.coordinador, url, {visita_id: '00000000-0000-4000-8000-000000000000', ...contenido()})).status, 404);
  const entrada = (await owner.query("SELECT id FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='entrada' LIMIT 1", [config.labId, u.unitId])).rows[0].id;
  let r = await http.post(S.coordinador, url, {visita_id: entrada, ...contenido()});
  assert.equal(r.status, 422); assert.equal(r.body.code, 'VISITA_INVALIDA');
  r = await http.post(S.coordinador, url, {visita_id: visita.visita_id, ...contenido({staff_id: P['EMP-07']})});
  assert.equal(r.status, 422); assert.equal(r.body.code, 'PERSONAL_INVALIDO');
  // CX-08: ya no hay colaboradores ni responsable.
  r = await http.post(S.coordinador, url, {visita_id: visita.visita_id, ...contenido({colaboradores: [{staff_id: P['EMP-02'], porcentaje: '60'}]})});
  assert.equal(r.status, 400);
  r = await http.post(S.coordinador, url, {visita_id: visita.visita_id, ...contenido({responsable_staff_id: P['EMP-01']})});
  assert.equal(r.status, 400);
  r = await http.post(S.coordinador, url, {visita_id: visita.visita_id, ...contenido({marcas: ['bono_calidad']})});
  assert.equal(r.status, 400, 'el bono de calidad ya no existe (CX-07)');
  r = await http.post(S.coordinador, url, {visita_id: visita.visita_id, ...contenido({motivo: ''})});
  assert.equal(r.status, 400, 'motivo obligatorio');
  // Registro válido: unidades = cantidad del trabajo.
  const body = {visita_id: visita.visita_id, ...contenido({complejidad: 'media', marcas: ['penalizacion_retrabajo']})};
  r = await http.post(S.coordinador, url, body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.participation_code, /^PAR-\d{5,}$/);
  const replay = await http.post(S.coordinador, url, body, {key: r.key});
  assert.deepEqual(replay.body, r.body);
  assert.equal((await http.post(S.coordinador, url, {...body, tiempo_min: 31}, {key: r.key})).body.code, 'OPERACION_REUTILIZADA');
  r = await http.post(S.coordinador, url, body);
  assert.equal(r.status, 409); assert.equal(r.body.code, 'PARTICIPACION_EXISTENTE');
  d = await detalleUnidad(u);
  const p = d.visitas[0].participacion;
  assert.equal(p.persona.staff_id, P['EMP-01']);
  assert.equal(p.unidades, '1.0000');
  // CX-07: sin bonos (ni por prioridad alta); la penalización de la semilla está apagada: 22 × 1.15 = 25.30 → 25 en una sola línea.
  assert.deepEqual(p.calculo.lineas.map(l => [l.ajuste_pct, l.monto]), [['0.0000', '25.0000']]);
  const audit = (await owner.query("SELECT action,data->>'motivo' AS motivo FROM audit_entries WHERE laboratory_id=$1 AND entity='participacion' AND entity_id=$2", [config.labId, p.id])).rows;
  assert.deepEqual(audit, [{action: 'participacion_registrada', motivo: 'Registro de prueba'}]);
});

test('corrección con motivo: versiones append-only, anulación y restauración; evidencia en archivos', async () => {
  const u = await unidadNueva();
  await avanzar(u, {staff_id: P['EMP-01'], evidencia: false, completitud: 'completa'});
  let p = (await detalleUnidad(u)).visitas[0].participacion;
  assert.equal(p.calculo.resultado, 'excluida');
  assert.equal(p.calculo.motivo, 'SIN_EVIDENCIA');
  const url = `/api/v1/destajo/participaciones/${p.id}/correccion`;
  let r = await http.post(S.coordinador, url, {expected_revision: '9', ...contenido()});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'REVISION_CAMBIO');
  assert.equal((await http.post(S.tecnico, url, {expected_revision: p.revision, ...contenido()})).status, 403);
  r = await http.post(S.coordinador, url, {expected_revision: p.revision, ...contenido({completitud: 'parcial', unidades: '0.5', motivo: 'Se completa el registro'})});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.revision, '2');
  p = (await detalleUnidad(u)).visitas[0].participacion;
  assert.equal(p.calculo.motivo, 'PARCIAL_NO_PAGABLE', 'la regla de ejemplo no paga el trabajo parcial');
  r = await http.post(S.coordinador, url, {expected_revision: '2', ...contenido({anulada: true, motivo: 'Registro duplicado'})});
  assert.equal(r.status, 200); assert.equal(r.body.anulada, true);
  p = (await detalleUnidad(u)).visitas[0].participacion;
  assert.equal(p.calculo.motivo, 'ANULADA');
  r = await http.post(S.coordinador, url, {expected_revision: '3', ...contenido({motivo: 'No era duplicado'})});
  assert.equal(r.status, 200);
  // Evidencia: subir un archivo crea una versión nueva de la participación (revisión 5) con su motivo.
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4ec0000000049454e44ae426082', 'hex');
  const up = await http.raw(S.tecnico, {method: 'POST', url: `/api/v1/archivos?entidad=participacion_destajo&id=${p.id}&nombre=evidencia.png&visibilidad=interna`,
    payload: png, headers: {'content-type': 'application/octet-stream', 'idempotency-key': crypto.randomUUID()}});
  assert.equal(up.status, 403, 'el técnico no registra destajo');
  const ok = await http.raw(S.coordinador, {method: 'POST', url: `/api/v1/archivos?entidad=participacion_destajo&id=${p.id}&nombre=evidencia.png&visibilidad=interna`,
    payload: png, headers: {'content-type': 'application/octet-stream', 'idempotency-key': crypto.randomUUID()}});
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const h = await http.get(S.finanzas, `/api/v1/destajo/participaciones/${p.id}`);
  assert.equal(h.status, 200);
  assert.deepEqual(h.body.versiones.map(v => [v.revision, v.origen]), [['5', 'evidencia'], ['4', 'correccion'], ['3', 'correccion'], ['2', 'correccion'], ['1', 'tablero']]);
  assert.equal(h.body.versiones[1].motivo, 'No era duplicado');
  assert.equal(h.body.participacion.archivos, 1);
  assert.equal((await http.get(S.finanzas, `/api/v1/archivos?entidad=participacion_destajo&id=${p.id}`)).body.items.length, 1);
  assert.equal((await http.get(S.tecnico, `/api/v1/archivos?entidad=participacion_destajo&id=${p.id}`)).status, 403);
  // Descarga: quien lee destajo recibe exactamente los bytes subidos (re-autorizado; sin URL de almacenamiento); sin permiso sobre
  // la entidad dueña, 404 como si no existiera (un 403 revelaría que el archivo existe; ERP-DISENO §3).
  const archivo = ok.body.attachment_id ?? ok.body.id ?? (await http.get(S.finanzas, `/api/v1/archivos?entidad=participacion_destajo&id=${p.id}`)).body.items[0].id;
  const bajada = await app.inject({url: `/api/v1/archivos/${archivo}/contenido`, headers: {cookie: `innovatech_session=${S.finanzas.token}`}});
  assert.equal(bajada.statusCode, 200);
  assert.ok(Buffer.compare(bajada.rawPayload, png) === 0, 'el contenido descargado es idéntico al subido');
  assert.match(String(bajada.headers['content-disposition']), /evidencia\.png/);
  assert.equal((await app.inject({url: `/api/v1/archivos/${archivo}/contenido`, headers: {cookie: `innovatech_session=${S.tecnico.token}`}})).statusCode, 404);
  // Retiro: exige motivo y el permiso de registrar destajo; deja la versión «evidencia» y el archivo ya no se descarga (410).
  assert.equal((await http.post(S.finanzas, `/api/v1/archivos/${archivo}/retiro`, {reason: 'No corresponde'})).status, 403, 'finanzas lee la evidencia pero no la retira');
  assert.equal((await http.post(S.calidad, `/api/v1/archivos/${archivo}/retiro`, {reason: 'No corresponde'})).status, 404,
    'Calidad retira archivos de sus unidades pero no lee destajo: no se revela que el archivo existe');
  assert.equal((await http.post(S.coordinador, `/api/v1/archivos/${archivo}/retiro`, {reason: ''})).status, 400, 'el motivo es obligatorio');
  const retiro = await http.post(S.coordinador, `/api/v1/archivos/${archivo}/retiro`, {reason: 'Foto de otra UP (prueba)'});
  assert.equal(retiro.status, 200, JSON.stringify(retiro.body));
  const fila = (await owner.query('SELECT withdraw_reason,withdrawn_by IS NOT NULL AS por FROM attachments WHERE laboratory_id=$1 AND id=$2', [config.labId, archivo])).rows[0];
  assert.deepEqual(fila, {withdraw_reason: 'Foto de otra UP (prueba)', por: true});
  assert.equal((await app.inject({url: `/api/v1/archivos/${archivo}/contenido`, headers: {cookie: `innovatech_session=${S.finanzas.token}`}})).statusCode, 410);
  const h2 = await http.get(S.finanzas, `/api/v1/destajo/participaciones/${p.id}`);
  assert.equal(h2.body.participacion.archivos, 0);
  assert.deepEqual([h2.body.versiones[0].revision, h2.body.versiones[0].origen], ['6', 'evidencia']);
  assert.match(h2.body.versiones[0].motivo, /Evidencia retirada: evidencia\.png/);
  // Las versiones son inmutables también para el propietario.
  await assert.rejects(owner.query('UPDATE piecework_participation_versions SET reason=$3 WHERE laboratory_id=$1 AND participation_id=$2', [config.labId, p.id, 'x']), /immutable/);
});

test('motor de cálculo: aritmética exacta, saldo negativo explícito e incidencia sin tarifa (nunca tarifa cero)', async () => {
  const cfg = {porAmbito: {
    'destajo.tarifas': [{revision: 1, payload: {vigente_desde: '2026-01-01', tarifas: [{estacion: 'diseno', linea: 'fija', nodo: null, tarifa: '45'}]}}],
    'destajo.reglas_especialidad': [{revision: 1, payload: {vigente_desde: '2026-01-01', complejidad_por_defecto: 'simple', multiplicadores: {simple: '1', media: '1.15', alta: '1.3'}, por_linea: {}}}],
    'destajo.ajustes': [{revision: 1, payload: {vigente_desde: '2026-01-01', reglas: [
      {codigo: 'p1', etiqueta: 'p1', descripcion: null, tipo: 'penalizacion', condicion: 'marca_penalizacion_nc', porcentaje: '100', activo: true},
      {codigo: 'p2', etiqueta: 'p2', descripcion: null, tipo: 'penalizacion', condicion: 'marca_penalizacion_retrabajo', porcentaje: '50', activo: true}]}}],
    'destajo.reglas_estacion': [{revision: 1, payload: {vigente_desde: '2026-01-01', evidencia: 'declarada', pagar_parcial: true, redondeo: 'exacto', tiempo_como_trabajo: false}},
      {revision: 2, payload: {vigente_desde: '2026-06-01', evidencia: 'declarada', pagar_parcial: true, redondeo: 'centavo', tiempo_como_trabajo: false}}],
  }};
  const h = {id: 'x', revision: 1, work_date: '2026-05-10', voided: false, evidence_declared: true, files: 0, completeness: 'completa', station_code: 'diseno', station_label: 'Diseño',
    line_code: 'fija', line_label: 'Fija', node_code: 'diseno-cad', complexity: 'media', units: '1', priority: 'normal', marks: [], visit_number: 1,
    responsible_staff_id: 'r'};
  const c = await poolRuntime(config).connect();
  try {
    // 45 × 1.15 = 51.75 (bruto exacto, sin flotante). AUD-16 (David, 2026-10-06): una versión anterior con redondeo «exacto»
    // se paga al centavo (el importe a pagar siempre va en centavos).
    let [e] = await conMontos(c, [evaluar(h, cfg)]);
    assert.deepEqual(e.lines.map(l => l.gross), ['51.7500']);
    assert.deepEqual(e.lines.map(l => [l.amount, l.rounding]), [['51.7500', 'centavo']]);
    assert.equal(e.settings.reglas_estacion, '1', 'versión vigente a la fecha del trabajo');
    // Con la versión de junio (redondeo a centavo) y penalizaciones de 150 %: 51.75 × (1 − 1.5) = −25.875 → −25.88 (negativo explícito).
    [e] = await conMontos(c, [evaluar({...h, work_date: '2026-07-01', marks: ['penalizacion_nc', 'penalizacion_retrabajo']}, cfg)]);
    assert.deepEqual(e.lines.map(l => [l.adjustment_pct, l.amount]), [['-150.0000', '-25.8800']]);
    // CX-08: una versión anterior con colaboradores no se paga en silencio al 100 % del responsable: es una incidencia explícita.
    e = evaluar({...h, collaborators: [{staff_id: 'c', percent: '30'}]}, cfg);
    assert.equal(e.outcome, 'incidencia'); assert.equal(e.reason, 'COLABORADORES_RETIRADOS'); assert.deepEqual(e.lines, []);
    // Sin tarifa para la estación: incidencia, no cero.
    e = evaluar({...h, station_code: 'acabado'}, cfg);
    assert.equal(e.outcome, 'incidencia'); assert.equal(e.reason, 'SIN_TARIFA'); assert.equal(e.lines.length, 0);
    e = evaluar({...h, work_date: '2025-12-31'}, cfg);
    assert.equal(e.reason, 'CONFIGURACION_PENDIENTE');
  } finally {c.release();}
  // Un laboratorio sin ningún ámbito de destajo configurado no puede calcular: 409 CONFIGURACION_PENDIENTE (cliente
  // simulado sin versiones de configuración; la configuración real es inmutable y no se borra en la base de prueba).
  const sinConfiguracion = {query: async () => ({rows: []})};
  await assert.rejects(calcularPeriodo(sinConfiguracion, config, {periodo: {id: 'x', status: 'abierto', ends_on: '2026-01-15'}, actor: 'a', operation: 'o'}),
    e => e.status === 409 && e.code === 'CONFIGURACION_PENDIENTE');
});

test('nómina: cálculo trazable, incidencias, frescura, aprobación inmutable, pago manual y periodo siguiente', async () => {
  // Una UP propia con participación de hoy (EMP-01).
  const u = await unidadNueva();
  await avanzar(u, {staff_id: P['EMP-01'], evidencia: true, completitud: 'completa', tiempo_min: 20});
  const mia = (await detalleUnidad(u)).visitas[0].participacion;
  // Una segunda persona con saldo (sin colaboradores, CX-08): deja un pendiente tras el primer pago y dos pagos para paginar.
  await avanzar(await unidadNueva(), {staff_id: P['EMP-02'], evidencia: true, completitud: 'completa', tiempo_min: 20});
  let p = await periodoAbierto();
  const url = `/api/v1/nomina/periodos/${p.id}`;
  for (const who of ['coordinador', 'tecnico', 'lectura']) assert.equal((await http.post(S[who], `${url}/calculo`, {expected_revision: p.revision})).status, 403, who);
  let r = await http.post(S.finanzas, `${url}/calculo`, {expected_revision: p.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let det = await leerPeriodo(p.id);
  // Línea trazable a la participación (unidad, folio, estación, tarifa, multiplicador, porcentaje).
  let emp = await http.get(S.finanzas, `${url}/empleados/${P['EMP-01']}`);
  assert.equal(emp.status, 200);
  const linea = emp.body.lineas.find(l => l.participation_id === mia.id);
  assert.ok(linea, 'la línea apunta a la participación');
  assert.deepEqual([linea.unit_code, linea.estacion, linea.tarifa, linea.multiplicador, linea.porcentaje, linea.monto],
    [mia.unit_code, 'Escaneo', '22.0000', '1.0000', '100.0000', '22.0000']);
  assert.equal('rol' in linea, false, 'CX-08: la línea no distingue responsable ni colaborador');

  // Incidencia: una versión de tarifas vigente desde hoy sin escaneo/fija deja la participación sin tarifa.
  const hoyLab = await hoy();
  const original = await guardarAjuste('destajo.tarifas', t => ({...t, vigente_desde: hoyLab, tarifas: t.tarifas.filter(x => !(x.estacion === 'escaneo' && x.linea === 'fija'))}),
    'Prueba: sin tarifa de escaneo fija');
  det = await leerPeriodo(p.id);
  assert.equal(det.frescura.vigente, false); assert.equal(det.frescura.configuracion, true);
  r = await http.post(S.finanzas, `${url}/calculo`, {expected_revision: det.periodo.revision});
  assert.equal(r.status, 200);
  assert.ok(r.body.incidents >= 1);
  det = await leerPeriodo(p.id);
  assert.ok(det.incidencias.some(i => i.participation_id === mia.id && i.motivo === 'SIN_TARIFA'));
  r = await http.post(S.finanzas, `${url}/revision`, {expected_revision: det.periodo.revision});
  assert.equal(r.status, 200);
  r = await http.post(S.finanzas, `${url}/aprobacion`, {expected_revision: r.body.revision});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'PERIODO_CON_INCIDENCIAS');
  det = await leerPeriodo(p.id);
  r = await http.post(S.finanzas, `${url}/calculo`, {expected_revision: det.periodo.revision});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'PERIODO_NO_ABIERTO', 'en revisión no se recalcula');
  r = await http.post(S.finanzas, `${url}/reapertura`, {expected_revision: det.periodo.revision, motivo: 'Se corrige la tarifa faltante'});
  assert.equal(r.status, 200);
  await guardarAjuste('destajo.tarifas', () => ({...original, vigente_desde: hoyLab}), 'Prueba: se restablece la tarifa');
  r = await http.post(S.finanzas, `${url}/calculo`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200); assert.equal(r.body.incidents, 0);
  // En revisión: ajuste manual con motivo; una corrección posterior deja el cálculo desactualizado.
  r = await http.post(S.finanzas, `${url}/revision`, {expected_revision: (await leerPeriodo(p.id)).periodo.revision});
  assert.equal(r.status, 200);
  r = await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: r.body.revision, staff_id: P['EMP-01'], monto: '-5.50', motivo: 'Descuento de prueba'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // Saldo negativo explícito (sin recorte a cero): un descuento mayor que lo ganado deja el total negativo.
  r = await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: r.body.revision, staff_id: P['EMP-03'], monto: '-99999.00', motivo: 'Descuento mayor que lo ganado (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: r.body.revision, staff_id: P['EMP-01'], monto: '0', motivo: 'x'})).status, 400);
  r = await http.post(S.coordinador, `/api/v1/destajo/participaciones/${mia.id}/correccion`, {expected_revision: mia.revision,
    ...contenido({tiempo_min: 45, motivo: 'El tiempo real fue mayor'})});
  assert.equal(r.status, 200);
  det = await leerPeriodo(p.id);
  assert.equal(det.frescura.cambiadas, 1);
  // AUD-09: Finanzas registró ajustes de este periodo, así que no lo aprueba; quien no los registró (Recepción) choca con el
  // cálculo desactualizado.
  r = await http.post(S.finanzas, `${url}/aprobacion`, {expected_revision: det.periodo.revision});
  assert.deepEqual([r.status, r.body.code], [409, 'SEGREGACION_FUNCIONES']);
  r = await http.post(S.recepcion, `${url}/aprobacion`, {expected_revision: det.periodo.revision});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'CALCULO_DESACTUALIZADO');
  r = await http.post(S.finanzas, `${url}/reapertura`, {expected_revision: det.periodo.revision, motivo: 'Recalcular tras corrección'});
  r = await http.post(S.finanzas, `${url}/calculo`, {expected_revision: r.body.revision});
  r = await http.post(S.finanzas, `${url}/revision`, {expected_revision: r.body.revision});
  // Segregación configurable: con separar_calculo_y_aprobacion, quien calculó no aprueba.
  await guardarAjuste('nomina.politica', x => ({...x, separar_calculo_y_aprobacion: true}), 'Prueba de segregación');
  let rr = await http.post(S.finanzas, `${url}/aprobacion`, {expected_revision: r.body.revision});
  assert.equal(rr.status, 409); assert.equal(rr.body.code, 'SEGREGACION_FUNCIONES');
  // Aprueba otra persona con «Pagos y costos»: Recepción (en la semilla de desarrollo, DEC-5).
  rr = await http.post(S.recepcion, `${url}/aprobacion`, {expected_revision: r.body.revision});
  assert.equal(rr.status, 200, JSON.stringify(rr.body)); assert.equal(rr.body.status, 'aprobado');
  await guardarAjuste('nomina.politica', x => ({...x, separar_calculo_y_aprobacion: false}), 'Fin de la prueba de segregación');

  // Aprobado = inmutable: sin recálculo, sin ajustes, sin corregir lo liquidado ni su evidencia.
  det = await leerPeriodo(p.id);
  assert.equal((await http.post(S.finanzas, `${url}/calculo`, {expected_revision: det.periodo.revision})).body.code, 'PERIODO_NO_ABIERTO');
  assert.equal((await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: det.periodo.revision, staff_id: P['EMP-01'], monto: '1', motivo: 'x'})).body.code, 'PERIODO_CERRADO');
  const actual = (await http.get(S.coordinador, `/api/v1/destajo/participaciones/${mia.id}`)).body.participacion;
  assert.equal(actual.liquidada.code, det.periodo.period_code);
  r = await http.post(S.coordinador, `/api/v1/destajo/participaciones/${mia.id}/correccion`, {expected_revision: actual.revision, ...contenido({motivo: 'Tarde'})});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'PARTICIPACION_LIQUIDADA');
  await assert.rejects(owner.query('UPDATE payroll_lines SET amount=0 WHERE laboratory_id=$1 AND period_id=$2', [config.labId, p.id]), /immutable/);
  await assert.rejects(owner.query("UPDATE payroll_periods SET status='abierto',revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, p.id]), /transition/);

  // Total negativo: el corte queda «sin pago» y no se puede pagar.
  const negativo = (await leerPeriodo(p.id)).empleados.find(e => e.staff_id === P['EMP-03']);
  assert.ok(negativo.total.startsWith('-'), negativo.total);
  assert.equal(negativo.estado, 'sin-pago');
  r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: det.periodo.revision, staff_ids: [P['EMP-03']], metodo: 'efectivo'});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'SIN_SALDO_A_PAGAR');
  det = await leerPeriodo(p.id);
  // Pago manual por empleado: importe = total aprobado calculado por el servidor (líneas + ajustes).
  emp = await http.get(S.finanzas, `${url}/empleados/${P['EMP-01']}`);
  assert.equal(emp.body.estado, 'aprobado');
  const esperado = emp.body.total;
  // Una sola persona cobra los 22 completos; ajuste −5.50 sumado a sus demás líneas del periodo.
  assert.ok(emp.body.lineas.some(l => l.participation_id === mia.id && l.monto === '22.0000'));
  assert.equal((await http.post(S.coordinador, `${url}/pagos`, {expected_revision: det.periodo.revision, staff_ids: [P['EMP-01']], metodo: 'transferencia'})).status, 403);
  r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: det.periodo.revision, staff_ids: [P['EMP-01']], metodo: 'cheque'});
  assert.equal(r.status, 400);
  r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: det.periodo.revision, staff_ids: [P['EMP-01']], metodo: 'transferencia', referencia: 'SPEI-PRUEBA'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.pagos[0].amount, esperado);
  assert.match(r.body.pagos[0].folio, /^PN-\d{5,}$/);
  r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: r.body.revision, staff_ids: [P['EMP-01']], metodo: 'transferencia'});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'PAGO_REGISTRADO');
  det = await leerPeriodo(p.id);
  r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: det.periodo.revision, metodo: 'efectivo'});
  assert.equal(r.status, 200); assert.equal(r.body.status, 'pagado'); assert.equal(r.body.pendientes, 0);
  // Los pagos los ve quien tiene «Pagos y costos» (Recepción en la semilla de desarrollo, DEC-5).
  const pagos = await http.get(S.recepcion, `/api/v1/nomina/pagos?periodo=${p.id}`);
  assert.equal(pagos.status, 200);
  assert.ok(pagos.body.items.some(x => x.staff_id === P['EMP-01'] && x.monto === esperado && x.referencia === 'SPEI-PRUEBA'));
  const pagina = await http.get(S.finanzas, `/api/v1/nomina/pagos?periodo=${p.id}&limit=1`);
  assert.equal(pagina.body.items.length, 1); assert.ok(pagina.body.next_cursor);
  assert.equal((await http.get(S.finanzas, `/api/v1/nomina/pagos?cursor=${pagina.body.next_cursor}`)).body.code, 'CURSOR_INCOMPATIBLE');

  // Periodo siguiente: traslape 409, consecutivo 201, segundo en curso 409.
  r = await http.post(S.finanzas, '/api/v1/nomina/periodos', {desde: det.periodo.hasta, hasta: det.periodo.hasta, etiqueta: 'Traslapado'});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'PERIODO_TRASLAPADO');
  const sig = (await owner.query("SELECT ($1::date+1)::text AS a,($1::date+15)::text AS b", [det.periodo.hasta])).rows[0];
  r = await http.post(S.finanzas, '/api/v1/nomina/periodos', {desde: sig.a, hasta: sig.b, etiqueta: 'Periodo siguiente (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.match(r.body.period_code, /^NOM-\d{4,}$/);
  const sig2 = (await owner.query("SELECT ($1::date+1)::text AS a", [sig.b])).rows[0];
  r = await http.post(S.finanzas, '/api/v1/nomina/periodos', {desde: sig2.a, hasta: sig2.a, etiqueta: 'Otro'});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'PERIODO_EN_CURSO');
  const resumen = await http.get(S.finanzas, '/api/v1/nomina/resumen');
  assert.equal(resumen.status, 200); assert.equal(resumen.body.periodo_en_curso.estado, 'abierto');
});

test('privilegios del runtime sin deriva respecto del contrato declarado', async () => {
  const role = (await owner.query("SELECT oid FROM pg_roles WHERE rolname='innovatech_api'")).rows[0].oid;
  const c = await owner.connect();
  try {
    const drift = await runtimePrivilegeDrift(c, role);
    assert.deepEqual(drift, {extra: [], missing: [], triggers: []});
  } finally {c.release();}
  const api = poolRuntime(config);
  try {
    await assert.rejects(api.query('UPDATE payroll_lines SET amount=0'), /permission denied/);
    await assert.rejects(api.query("UPDATE piecework_participations SET origin='registro'"), /permission denied/);
  } finally {await api.end();}
});
