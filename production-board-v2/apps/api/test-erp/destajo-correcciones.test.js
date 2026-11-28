import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, pagosYCostos, USERS} from './helpers.js';
import {AMBITOS} from '../src/ajustes/destajo.js';
import {evaluar, conMontos, periodo as cargarPeriodo, calcularPeriodo, enviarRevision, reabrirPeriodo, cancelarPeriodo, abrirPeriodo} from '../src/dominio/destajo.js';
import * as nomina from '../src/dominio/destajo.js';
import {runtimePrivilegeDrift} from '../src/database-identity.js';
import {operacion} from '../src/semillas/_util.js';

// Etapa 3 C de la auditoría técnica del 2026-10-06 (migración 062), sobre PostgreSQL real:
//  · H-08 (REQ-03): con pagar_parcial, un parcial sin unidades da 422 (o queda excluido) y 1 de 3 unidades paga 1/3;
//  · H-27 (REQ-13, AUD-08): visitas de un adelanto o de una corrección de ubicación sin destajo; el periodo siguiente no repite
//    lo liquidado y la base impide liquidar dos veces aunque el código fallara; cancelar un periodo abierto; reversar un pago;
//  · H-41 (SEG-02, AUD-09): cuatro ojos en ajustes, aprobación, pago y reverso; reglas encendidas y excepción auditada;
//  · H-89 (DAT-05, AUD-16): ningún importe a pagar con más de 2 decimales con ninguna configuración válida.
// Revisión independiente de la etapa 3 (hallazgos R19, R20, R21/R28 y R31; migración 063):
//  · R19: una corrección de ubicación de dos o más nodos no vuelve a pagar los nodos intermedios; un nodo que saltó un adelanto
//    sí se paga al completarlo tras la corrección;
//  · R20: un parcial corregido a «completa» sin unidades se paga por la cantidad vigente del trabajo;
//  · R21/R28: el rastro de una regla de cuatro ojos apagada cita la versión de la política que la apagó;
//  · R31: la base solo admite un pago que nace vigente y un periodo que nace abierto.
// Las pruebas comparten el periodo en curso (único por diseño) y lo dejan abierto, sin ajustes, al terminar.
let app, http;
const S = {};
const P = {};
const lab = config.labId;
const staff = code => owner.query('SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code=$2', [lab, code]).then(r => r.rows[0].id);
const CON_PAGOS = ['finanzas'];
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'finanzas', 'recepcion']) S[u] = await sesion(u);
  for (const code of ['EMP-01', 'EMP-02', 'EMP-05', 'EMP-06', 'EMP-07']) P[code] = await staff(code);
  // Dos personas con «Pagos y costos» (Recepción en la semilla de desarrollo y Finanzas, como lo haría el administrador): los cuatro ojos.
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});

// ── Utilidades (como en destajo.test.js) ─────────────────────────────────────────────────────────────────────────
async function unidadNueva({quantity = '1'} = {}) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', quantity});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.body.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const unit = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body.units[0];
  return {orderId, unitId: unit.id, revision: unit.revision};
}
async function mover(u, ruta, body, quien = S.coordinador) {
  const r = await http.post(quien, `/api/v1/produccion/unidades/${u.unitId}/${ruta}`, {expected_revision: u.revision, ...body});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  u.revision = r.body.revision;
  return r.body;
}
const avanzar = (u, participacion) => mover(u, 'avance', participacion ? {participacion} : {}, participacion ? S.coordinador : S.tecnico);
const detalleUnidad = async (u, who = S.recepcion) => {
  const r = await http.get(who, `/api/v1/destajo/unidades/${u.unitId}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const contenido = (extra = {}) => ({responsable_staff_id: P['EMP-01'], colaboradores: [], complejidad: null, evidencia: true, completitud: 'completa',
  tiempo_min: 30, marcas: [], motivo: 'Registro de prueba (062)', ...extra});
const participacion = (extra = {}) => ({responsable_staff_id: P['EMP-01'], colaboradores: [], evidencia: true, completitud: 'completa', ...extra});
async function guardarAjuste(scope, cambiar, motivo) {
  const cur = await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`);
  assert.equal(cur.status, 200);
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.body.revision, payload: cambiar(structuredClone(cur.body.payload)), reason: motivo});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
const leerPeriodo = async (id, who = S.finanzas) => {
  const r = await http.get(who, `/api/v1/nomina/periodos/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const revisionDe = async id => (await leerPeriodo(id)).periodo.revision;
const diaMas = async (fecha, n) => (await owner.query('SELECT ($1::date+$2::int)::text AS d', [fecha, n])).rows[0].d;
const hoy = async () => (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
// Deja un periodo ABIERTO: el en curso (reabierto si estaba en revisión) o uno nuevo tras el último.
async function periodoAbierto() {
  let list = (await http.get(S.finanzas, '/api/v1/nomina/periodos')).body;
  const p = list.items.find(x => ['abierto', 'en_revision'].includes(x.estado));
  if (p?.estado === 'en_revision') {
    const r = await http.post(S.finanzas, `/api/v1/nomina/periodos/${p.id}/reapertura`, {expected_revision: p.revision, motivo: 'Preparación de la prueba'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  if (!p) await abrirSiguiente();
  list = (await http.get(S.finanzas, '/api/v1/nomina/periodos')).body;
  return list.items.find(x => x.estado === 'abierto');
}
async function abrirSiguiente(etiqueta = 'Periodo de prueba (062)') {
  const list = (await http.get(S.finanzas, '/api/v1/nomina/periodos')).body;
  const desde = list.ultimo_hasta ? await diaMas(list.ultimo_hasta, 1) : await hoy();
  const hasta = (await owner.query('SELECT greatest($1::date+14,$2::date)::text AS d', [desde, await hoy()])).rows[0].d;
  const r = await http.post(S.finanzas, '/api/v1/nomina/periodos', {desde, hasta, etiqueta});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.period_id, code: r.body.period_code, desde, hasta};
}
// Calcula (Finanzas), envía a revisión (Finanzas) y aprueba (Recepción, que no calculó ni registró ajustes).
async function calcularYAprobar(id) {
  let r = await http.post(S.finanzas, `/api/v1/nomina/periodos/${id}/calculo`, {expected_revision: await revisionDe(id)});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.incidents, 0, 'sin incidencias');
  r = await http.post(S.finanzas, `/api/v1/nomina/periodos/${id}/revision`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.recepcion, `/api/v1/nomina/periodos/${id}/aprobacion`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
// Una transacción que siempre se deshace (pruebas directas contra la base).
async function enTransaccion(pool, fn) {
  const c = await pool.connect();
  try {await c.query('BEGIN'); return await fn(c);} finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
}
const auditoria = async (operationId, action) => (await owner.query('SELECT data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action=$3',
  [lab, operationId, action])).rows[0]?.data;
const ESCALA2 = /^-?\d+\.\d{2}00$/;

// Configuración mínima del motor (pura, sin base): como el motor de destajo.test.js.
const CFG = (estacion = {}) => ({porAmbito: {
  'destajo.tarifas': [{revision: 1, payload: {vigente_desde: '2026-01-01', tarifas: [{estacion: 'diseno', linea: 'fija', nodo: null, responsable: '123.45', colaborador: null}]}}],
  'destajo.reglas_especialidad': [{revision: 1, payload: {vigente_desde: '2026-01-01', complejidad_por_defecto: 'simple', multiplicadores: {simple: '1', media: '1.15', alta: '1.3'},
    porcentaje_colaborador_default: '30', por_linea: {}}}],
  'destajo.ajustes': [{revision: 1, payload: {vigente_desde: '2026-01-01', reglas: [
    {codigo: 'bono-alta', etiqueta: 'bono', descripcion: null, tipo: 'bono', condicion: 'prioridad_alta', porcentaje: '5.5', aplica_a: 'colaboradores', activo: true}]}}],
  'destajo.reglas_estacion': [{revision: 1, payload: {vigente_desde: '2026-01-01', evidencia: 'declarada', pagar_parcial: true, redondeo: 'centavo', tiempo_como_trabajo: false, ...estacion}}],
}});
const HECHO = {id: 'x', revision: 1, work_date: '2026-05-10', voided: false, visit_origin: null, evidence_declared: true, files: 0, completeness: 'completa', units_declared: false,
  station_code: 'diseno', station_label: 'Diseño', line_code: 'fija', line_label: 'Fija', node_code: 'diseno-cad', complexity: 'media', units: '3', priority: 'normal',
  marks: [], visit_number: 1, responsible_staff_id: 'r', collaborators: []};

test('H-08: con pagar_parcial, un parcial sin unidades da 422 (registro, corrección y base) o queda excluido; 1 de 3 unidades paga 1/3', async () => {
  await guardarAjuste('destajo.reglas_estacion', x => ({...x, pagar_parcial: true}), 'Prueba H-08: se paga el trabajo parcial');
  try {
    const url = '/api/v1/destajo/participaciones';
    // Parcial sin unidades: 422; con 1 de 3 unidades: escaneo · fija 22 × 1 × 1.00 = 22 (la tercera parte del trabajo completo).
    const u = await unidadNueva({quantity: '3'});
    await avanzar(u);
    const visita = (await detalleUnidad(u)).visitas[0];
    let r = await http.post(S.coordinador, url, {visita_id: visita.visita_id, ...contenido({completitud: 'parcial'})});
    assert.deepEqual([r.status, r.body.code], [422, 'UNIDADES_REQUERIDAS']);
    r = await http.post(S.coordinador, url, {visita_id: visita.visita_id, ...contenido({completitud: 'parcial', unidades: '1'})});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    let parcial = (await detalleUnidad(u)).visitas[0].participacion;
    assert.deepEqual([parcial.calculo.resultado, parcial.unidades, parcial.unidades_declaradas], ['pagable', '1.0000', true]);
    // Mismo trabajo completo (sin unidades: la cantidad del trabajo, 3).
    const u2 = await unidadNueva({quantity: '3'});
    await avanzar(u2);
    const v2 = (await detalleUnidad(u2)).visitas[0];
    r = await http.post(S.coordinador, url, {visita_id: v2.visita_id, ...contenido()});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    let completa = (await detalleUnidad(u2)).visitas[0].participacion;
    assert.deepEqual([completa.calculo.monto_estacion, parcial.calculo.monto_estacion], ['66.0000', '22.0000'], '1 de 3 unidades = 1/3 del monto');
    assert.equal(completa.unidades_declaradas, false);
    // Corregir a parcial sin unidades: 422 (no hereda la cantidad del trabajo); con 1.5 unidades: la mitad.
    const corr = `${url}/${completa.id}/correccion`;
    r = await http.post(S.coordinador, corr, {expected_revision: completa.revision, ...contenido({completitud: 'parcial', motivo: 'Solo hizo una parte'})});
    assert.deepEqual([r.status, r.body.code], [422, 'UNIDADES_REQUERIDAS']);
    r = await http.post(S.coordinador, corr, {expected_revision: completa.revision, ...contenido({completitud: 'parcial', unidades: '1.5', motivo: 'Solo hizo la mitad'})});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    completa = (await detalleUnidad(u2)).visitas[0].participacion;
    assert.equal(completa.calculo.monto_estacion, '33.0000');
    // Un parcial ya declarado conserva sus unidades si la corrección no las trae.
    r = await http.post(S.coordinador, corr, {expected_revision: completa.revision, ...contenido({completitud: 'parcial', marcas: ['bono_calidad'], motivo: 'Marca de calidad'})});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await detalleUnidad(u2)).visitas[0].participacion.unidades, '1.5000');

    // Desde el tablero (que no trae unidades) el parcial no se materializa: queda en cuarentena con el motivo y se registra a mano.
    const u3 = await unidadNueva();
    await avanzar(u3, participacion({completitud: 'parcial'}));
    const v3 = (await detalleUnidad(u3)).visitas[0];
    assert.equal(v3.participacion, null);
    assert.match(v3.cuarentena, /UNIDADES_REQUERIDAS/);

    // La base lo repite aunque el código fallara: una versión parcial vigente sin unidades declaradas no se guarda.
    const pid = parcial.id;
    await enTransaccion(owner, async c => {
      await assert.rejects(c.query(`INSERT INTO piecework_participation_versions(laboratory_id,participation_id,revision,responsible_staff_id,evidence_declared,completeness,
        units,units_declared,source,reason,actor_id) VALUES($1,$2,$3,$4,true,'parcial',3,false,'correccion','Prueba H-08 en la base',$5)`,
      [lab, pid, Number(parcial.revision) + 1, P['EMP-01'], USERS.coordinador]), /UNIDADES_REQUERIDAS/);
    });

    // Un parcial heredado (sin unidades declaradas, anterior a 062) queda excluido con su motivo, nunca pagado completo.
    const c = await new pg.Pool(config.db).connect();
    try {
      let e = evaluar({...HECHO, completeness: 'parcial', units_declared: false}, CFG());
      assert.deepEqual([e.outcome, e.reason], ['excluida', 'PARCIAL_SIN_UNIDADES']);
      [e] = await conMontos(c, [evaluar({...HECHO, completeness: 'parcial', units_declared: true, units: '1'}, CFG())]);
      assert.deepEqual([e.outcome, e.station_amount], ['pagable', '141.9675'], '123.45 × 1 × 1.15');
      e = evaluar({...HECHO, completeness: 'parcial', units_declared: true, units: '1'}, CFG({pagar_parcial: false}));
      assert.deepEqual([e.outcome, e.reason], ['excluida', 'PARCIAL_NO_PAGABLE']);
    } finally {c.release();}
  } finally {
    await guardarAjuste('destajo.reglas_estacion', x => ({...x, pagar_parcial: false}), 'Fin de la prueba H-08');
  }
});

test('R20 (H-08): un parcial corregido a «completa» sin unidades se paga por la cantidad vigente del trabajo, sin declararlas', async () => {
  await guardarAjuste('destajo.reglas_estacion', x => ({...x, pagar_parcial: true}), 'Prueba R20: se paga el trabajo parcial');
  try {
    const url = '/api/v1/destajo/participaciones';
    const vista = x => [x.completitud, x.unidades, x.unidades_declaradas, x.calculo.monto_estacion];
    // Parcial de 1 sobre 3: escaneo · fija 22 × 1 = 22.
    const u = await unidadNueva({quantity: '3'});
    await avanzar(u);
    const visita = (await detalleUnidad(u)).visitas[0];
    let r = await http.post(S.coordinador, url, {visita_id: visita.visita_id, ...contenido({completitud: 'parcial', unidades: '1'})});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    let x = (await detalleUnidad(u)).visitas[0].participacion;
    assert.deepEqual(vista(x), ['parcial', '1.0000', true, '22.0000']);
    // Se corrige a «completa» sin unidades: no conserva la unidad del parcial; paga las 3 del trabajo (66), sin declararlas.
    const corr = `${url}/${x.id}/correccion`;
    r = await http.post(S.coordinador, corr, {expected_revision: x.revision, ...contenido({completitud: 'completa', motivo: 'Terminó el trabajo completo (R20)'})});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    x = (await detalleUnidad(u)).visitas[0].participacion;
    assert.deepEqual(vista(x), ['completa', '3.0000', false, '66.0000'], 'completa sin unidades = cantidad del trabajo, como el registro');
    // La participación y su visita traen la cantidad vigente del trabajo: el diálogo la muestra al vaciar las unidades.
    const d = await detalleUnidad(u);
    assert.deepEqual([d.visitas[0].participacion.cantidad_trabajo, d.visitas[0].cantidad_trabajo], ['3', '3']);
    // Con unidades explícitas se conservan como declaradas (completa o parcial); un parcial declarado las conserva si no llegan.
    r = await http.post(S.coordinador, corr, {expected_revision: x.revision, ...contenido({completitud: 'completa', unidades: '2', motivo: 'Unidades explícitas (R20)'})});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    x = (await detalleUnidad(u)).visitas[0].participacion;
    assert.deepEqual(vista(x), ['completa', '2.0000', true, '44.0000']);
    r = await http.post(S.coordinador, corr, {expected_revision: x.revision, ...contenido({completitud: 'parcial', unidades: '1.5', motivo: 'Vuelve a parcial (R20)'})});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    x = (await detalleUnidad(u)).visitas[0].participacion;
    r = await http.post(S.coordinador, corr, {expected_revision: x.revision, ...contenido({completitud: 'parcial', marcas: ['bono_calidad'], motivo: 'Solo la marca (R20)'})});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    x = (await detalleUnidad(u)).visitas[0].participacion;
    assert.deepEqual(vista(x).slice(0, 3), ['parcial', '1.5000', true]);
  } finally {
    await guardarAjuste('destajo.reglas_estacion', x => ({...x, pagar_parcial: false}), 'Fin de la prueba R20');
  }
});

test('AUD-08: las visitas que nacen de un adelanto o de una corrección de ubicación no generan destajo (sin cambiar el flujo)', async () => {
  const url = '/api/v1/destajo/participaciones';
  // Adelanto (supervisión): su salida queda marcada; no se registra y la base no admite su participación.
  const u = await unidadNueva();
  await mover(u, 'adelanto', {to_node: 2, motivo: 'Ya estaba escaneada (prueba)'});
  let d = await detalleUnidad(u);
  assert.equal(d.visitas.length, 1);
  assert.deepEqual(d.visitas[0].sin_destajo, {origen: 'adelanto', texto: 'Nace de un adelanto: no genera destajo'});
  assert.deepEqual([d.unidad.visitas_sin_registro, d.unidad.visitas_sin_destajo], [0, 1], 'no cuenta como «sin registro»');
  let r = await http.post(S.coordinador, url, {visita_id: d.visitas[0].visita_id, ...contenido()});
  assert.deepEqual([r.status, r.body.code], [422, 'VISITA_SIN_DESTAJO']);
  const ev = (await owner.query(`SELECT e.id,e.data,e.at,e.from_node,e.from_station_id,pu.order_id,pu.work_id,pu.line_id,pu.route_id,pu.route_version FROM production_unit_events e
    JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id) WHERE e.laboratory_id=$1 AND e.unit_id=$2 AND e.type='salida'`, [lab, u.unitId])).rows[0];
  assert.equal(ev.data.origen, 'adelanto');
  await enTransaccion(owner, async c => {
    await assert.rejects(c.query(`INSERT INTO piecework_participations(laboratory_id,id,unit_id,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,
      source_event_id,visit_number,work_at,priority,origin) VALUES($1,gen_random_uuid(),$2,$3,$4,$5,$6,$7,$8,$9,$10,1,$11,'normal','registro')`,
    [lab, u.unitId, ev.order_id, ev.work_id, ev.line_id, ev.route_id, ev.route_version, ev.from_node, ev.from_station_id, ev.id, ev.at]), /VISITA_SIN_DESTAJO/);
  });

  // Corrección de ubicación: la UP avanzó de más y vuelve a escaneo; la visita que nace de esa corrección no genera destajo,
  // aunque el avance traiga participación (el avance sí ocurre). La visita original y las siguientes, normales.
  const u2 = await unidadNueva();
  await avanzar(u2);
  await mover(u2, 'regreso', {to_node: 1, tipo: 'correccion-ubicacion', causa: 'La unidad seguía en escaneo (prueba)'});
  await avanzar(u2, participacion());
  await avanzar(u2);
  d = await detalleUnidad(u2);
  assert.deepEqual(d.visitas.map(v => [v.nodo.ordinal, v.sin_destajo?.origen ?? null]), [[1, null], [1, 'correccion_ubicacion'], [2, null]]);
  assert.deepEqual([d.visitas[1].participacion, d.visitas[1].cuarentena], [null, null], 'ni participación ni cuarentena');
  const datos = (await owner.query("SELECT data FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='salida' ORDER BY seq", [lab, u2.unitId])).rows;
  assert.deepEqual(datos[1].data, {origen: 'correccion_ubicacion'});
  r = await http.post(S.coordinador, url, {visita_id: d.visitas[1].visita_id, ...contenido()});
  assert.deepEqual([r.status, r.body.code], [422, 'VISITA_SIN_DESTAJO']);
  r = await http.post(S.coordinador, url, {visita_id: d.visitas[0].visita_id, ...contenido({motivo: 'La visita original sí genera destajo'})});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(d.unidad.visitas_sin_registro, 2, 'las visitas normales siguen «sin registro» hasta registrarse');
});

// R19 (AUD-08): la visita de un nodo que la UP ya había completado y que repite porque una corrección de ubicación la regresó
// antes de él no genera destajo: cada nodo del tramo [destino, origen) de la corrección, no solo el primero. Un nodo que la UP
// nunca había completado (lo saltó un adelanto) sí genera destajo al completarlo tras la corrección: ahí hubo trabajo.
test('R19 (AUD-08): una corrección de ubicación de dos o tres nodos no vuelve a pagar los nodos intermedios; el nodo que saltó un adelanto sí se paga', async () => {
  const url = '/api/v1/destajo/participaciones';
  const ruta = d => d.visitas.map(v => [v.nodo.ordinal, v.sin_destajo?.origen ?? null]);
  const resultados = d => d.visitas.map(v => v.participacion?.calculo?.resultado ?? (v.cuarentena ? 'cuarentena' : null));
  const corregirUbicacion = (u, toNode) => mover(u, 'regreso', {to_node: toNode, tipo: 'correccion-ubicacion', causa: 'La unidad seguía atrás (prueba R19)'});
  const otra = participacion({responsable_staff_id: P['EMP-02']});
  // La base no admite la participación de una visita sin destajo aunque el código fallara (062, guard_participation_visit).
  const insertarEnLaBase = visitaId => enTransaccion(owner, async c => {
    await assert.rejects(c.query(`INSERT INTO piecework_participations(laboratory_id,id,unit_id,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,
      source_event_id,visit_number,work_at,priority,origin)
      SELECT e.laboratory_id,gen_random_uuid(),e.unit_id,pu.order_id,pu.work_id,pu.line_id,pu.route_id,pu.route_version,e.from_node,e.from_station_id,e.id,2,e.at,'normal','registro'
      FROM production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id) WHERE e.laboratory_id=$1 AND e.id=$2`,
    [lab, visitaId]), /VISITA_SIN_DESTAJO/);
  });

  // Dos nodos: 1→2→3 con participación, corrección de 3 a 1 y 1→2→3→4. Escaneo y recepción ya se habían completado: su
  // repetición no cobra (ni se materializa la participación del avance, ni queda en cuarentena); diseño cobra una vez.
  const u = await unidadNueva();
  await avanzar(u, participacion());
  await avanzar(u, participacion());
  await corregirUbicacion(u, 1);
  await avanzar(u, otra);
  await avanzar(u, otra);
  await avanzar(u, participacion());
  let d = await detalleUnidad(u);
  assert.deepEqual(ruta(d), [[1, null], [2, null], [1, 'correccion_ubicacion'], [2, 'correccion_ubicacion'], [3, null]]);
  assert.deepEqual(resultados(d), ['pagable', 'pagable', null, null, 'pagable']);
  assert.deepEqual([d.destajo.pagables, d.destajo.estimado], [3, '85.0000'], 'escaneo 22 + recepción 18 + diseño 45: recepción no cobra dos veces');
  assert.deepEqual([d.unidad.visitas_sin_destajo, d.unidad.visitas_sin_registro], [2, 0]);
  const intermedia = d.visitas[3];
  const r = await http.post(S.coordinador, url, {visita_id: intermedia.visita_id, ...contenido({responsable_staff_id: P['EMP-02']})});
  assert.deepEqual([r.status, r.body.code], [422, 'VISITA_SIN_DESTAJO']);
  await insertarEnLaBase(intermedia.visita_id);

  // Tres nodos: 1→2→3→4, corrección de 4 a 1 y 1→2→3→4→5: los tres nodos del tramo repiten sin destajo.
  const u3 = await unidadNueva();
  for (let i = 0; i < 3; i++) await avanzar(u3, participacion());
  await corregirUbicacion(u3, 1);
  for (let i = 0; i < 4; i++) await avanzar(u3, otra);
  d = await detalleUnidad(u3);
  assert.deepEqual(ruta(d), [[1, null], [2, null], [3, null], [1, 'correccion_ubicacion'], [2, 'correccion_ubicacion'], [3, 'correccion_ubicacion'], [4, null]]);
  assert.deepEqual(resultados(d), ['pagable', 'pagable', 'pagable', null, null, null, 'pagable']);
  assert.deepEqual([d.destajo.pagables, d.destajo.estimado], [4, '113.0000'], 'escaneo 22 + recepción 18 + diseño 45 + fresado 28, una vez cada uno');
  for (const v of d.visitas.slice(3, 6)) await insertarEnLaBase(v.visita_id);

  // Adelanto de 1 a 3 (salta recepción) y corrección de 3 a 2: recepción nunca se había completado, así que completarla ahora
  // es trabajo real y cobra (la participación del avance se materializa); la salida del adelanto sigue sin destajo.
  const ua = await unidadNueva();
  await mover(ua, 'adelanto', {to_node: 3, motivo: 'Adelanto por error (prueba R19)'});
  await corregirUbicacion(ua, 2);
  await avanzar(ua, participacion());
  await avanzar(ua, participacion());
  d = await detalleUnidad(ua);
  assert.deepEqual(ruta(d), [[1, 'adelanto'], [2, null], [3, null]]);
  assert.deepEqual(resultados(d), [null, 'pagable', 'pagable']);

  // El nodo de origen de un adelanto ya tuvo una salida (la del adelanto, sin destajo): su repetición tras una corrección de
  // ubicación tampoco cobra, como cualquier nodo ya completado (interpretación de R19, por confirmar con David).
  const ub = await unidadNueva();
  await mover(ub, 'adelanto', {to_node: 3, motivo: 'Adelanto por error (prueba R19)'});
  await corregirUbicacion(ub, 1);
  await avanzar(ub);
  await avanzar(ub);
  d = await detalleUnidad(ub);
  assert.deepEqual(ruta(d), [[1, 'adelanto'], [1, 'correccion_ubicacion'], [2, null]]);

  // La repetición la provoca el último regreso que llevó la UP antes del nodo: si después de la corrección un regreso de otro
  // tipo (aquí, retorno operativo) vuelve a llevarla antes del nodo, esa repetición es la de siempre (DEC-3: se paga).
  const ur = await unidadNueva();
  for (let i = 0; i < 3; i++) await avanzar(ur);
  await corregirUbicacion(ur, 1);
  await mover(ur, 'adelanto', {to_node: 4, motivo: 'La corrección fue un error: vuelve a fresado (prueba R19)'});
  await mover(ur, 'regreso', {to_node: 2, tipo: 'retorno-operativo', causa: 'Se repite desde recepción (prueba R19)'});
  await avanzar(ur);
  await avanzar(ur);
  d = await detalleUnidad(ur);
  assert.deepEqual(ruta(d), [[1, null], [2, null], [3, null], [1, 'adelanto'], [2, null], [3, null]]);
});

const IDS = {};
test('H-27: el periodo siguiente no repite lo liquidado y la base impide liquidar dos veces la misma participación aunque el código fallara', async () => {
  const u = await unidadNueva();
  await avanzar(u, participacion());
  const x = (await detalleUnidad(u)).visitas[0].participacion;
  const p = await periodoAbierto();
  await calcularYAprobar(p.id);
  IDS.aprobado = p;
  const liquidada = (await owner.query('SELECT period_id FROM payroll_settlements WHERE laboratory_id=$1 AND participation_id=$2', [lab, x.id])).rows;
  assert.deepEqual(liquidada, [{period_id: p.id}], 'aprobar liquida cada participación pagable una vez');
  // Participación tardía (trabajo dentro del periodo aprobado, registrada después): entra al siguiente.
  const u2 = await unidadNueva();
  await avanzar(u2, participacion());
  const y = (await detalleUnidad(u2)).visitas[0].participacion;
  const p2 = await abrirSiguiente('Periodo siguiente (062)');
  IDS.siguiente = p2;
  const r = await http.post(S.finanzas, `/api/v1/nomina/periodos/${p2.id}/calculo`, {expected_revision: await revisionDe(p2.id)});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const items = (await owner.query(`SELECT i.participation_id,i.outcome FROM payroll_run_items i JOIN payroll_periods per ON (per.laboratory_id,per.id,per.current_run)=(i.laboratory_id,i.period_id,i.run)
    WHERE i.laboratory_id=$1 AND i.period_id=$2`, [lab, p2.id])).rows;
  assert.ok(!items.some(i => i.participation_id === x.id), 'lo liquidado no se repite');
  assert.deepEqual(items.find(i => i.participation_id === y.id)?.outcome, 'pagable', 'la tardía entra al siguiente');
  const repetidas = (await owner.query(`SELECT count(*)::int AS n FROM payroll_run_items i JOIN payroll_periods per ON (per.laboratory_id,per.id,per.current_run)=(i.laboratory_id,i.period_id,i.run)
    JOIN payroll_settlements s ON (s.laboratory_id,s.participation_id)=(i.laboratory_id,i.participation_id) WHERE i.laboratory_id=$1 AND i.period_id=$2`, [lab, p2.id])).rows[0].n;
  assert.equal(repetidas, 0, 'ninguna participación del cálculo siguiente está liquidada');
  // Corregir lo liquidado tampoco: se corrige con un ajuste en el periodo siguiente.
  const c409 = await http.post(S.coordinador, `/api/v1/destajo/participaciones/${x.id}/correccion`, {expected_revision: x.revision, ...contenido({motivo: 'Tarde'})});
  assert.deepEqual([c409.status, c409.body.code], [409, 'PARTICIPACION_LIQUIDADA']);

  // El código falla (simulado con el rol del runtime): una corrida del periodo siguiente incluye como pagable lo ya liquidado y
  // se intenta aprobar. La base lo rechaza; la transacción se deshace.
  const api = new pg.Pool(config.db);
  try {
    await enTransaccion(api, async c => {
      const per = (await c.query('SELECT current_run FROM payroll_periods WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, p2.id])).rows[0];
      const run = (await c.query('SELECT calculated_by,operation_id FROM payroll_runs WHERE laboratory_id=$1 AND period_id=$2 AND run=$3', [lab, p2.id, per.current_run])).rows[0];
      const nuevo = per.current_run + 1;
      await c.query(`INSERT INTO payroll_runs(laboratory_id,period_id,run,settings,participations,payable,excluded,incidents,lines,total,calculated_by,operation_id)
        VALUES($1,$2,$3,'{}',1,1,0,0,0,0,$4,$5)`, [lab, p2.id, nuevo, run.calculated_by, run.operation_id]);
      await c.query(`INSERT INTO payroll_run_items(laboratory_id,period_id,run,participation_id,participation_revision,work_date,outcome,settings,rate,multiplier,station_amount)
        VALUES($1,$2,$3,$4,$5,current_date,'pagable','{}',1,1,1)`, [lab, p2.id, nuevo, x.id, Number(x.revision)]);
      await c.query('UPDATE payroll_periods SET current_run=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, p2.id, nuevo]);
      await c.query("UPDATE payroll_periods SET status='en_revision',review_by=$3,review_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [lab, p2.id, USERS.finanzas]);
      await assert.rejects(c.query("UPDATE payroll_periods SET status='aprobado',approved_by=$3,approved_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
        [lab, p2.id, USERS.recepcion]), /PARTICIPACION_YA_LIQUIDADA/);
    });
    // Las liquidaciones solo las escribe el disparador de aprobación: el runtime no puede escribirlas ni borrarlas.
    await assert.rejects(api.query('INSERT INTO payroll_settlements SELECT * FROM payroll_settlements WHERE participation_id=$1', [x.id]), /permission denied/);
    await assert.rejects(api.query('DELETE FROM payroll_settlements WHERE participation_id=$1', [x.id]), /permission denied/);
  } finally {await api.end();}
  // Y su llave es la regla: ni el propietario liquida dos veces la misma participación.
  await enTransaccion(owner, async c => {
    await assert.rejects(c.query(`INSERT INTO payroll_settlements(laboratory_id,participation_id,period_id,run) SELECT laboratory_id,participation_id,period_id,run
      FROM payroll_settlements WHERE laboratory_id=$1 AND participation_id=$2`, [lab, x.id]), /payroll_settlements_pkey/);
  });
});

test('H-41 / AUD-09 y AUD-08: cuatro ojos en ajuste, aprobación, pago y reverso; corrección de un periodo aprobado; reverso con motivo', async () => {
  const p = IDS.aprobado, p2 = IDS.siguiente;
  const url = `/api/v1/nomina/periodos/${p2.id}`;
  // De fábrica las reglas vienen encendidas (semilla y valor por omisión del esquema).
  const politica = (await http.get(S.admin, '/api/v1/configuracion/ajustes/nomina.politica')).body.payload;
  assert.deepEqual([politica.prohibir_autoajuste, politica.separar_ajuste_y_aprobacion, politica.separar_aprobacion_y_pago, politica.separar_pago_y_reverso], [true, true, true, true]);
  const porOmision = AMBITOS['nomina.politica'].esquema.parse({separar_calculo_y_aprobacion: false, separar_aprobacion_y_pago: true, metodos_pago: ['efectivo']});
  assert.deepEqual([porOmision.prohibir_autoajuste, porOmision.separar_ajuste_y_aprobacion, porOmision.separar_pago_y_reverso], [true, true, true]);
  // AUD-46: la lista también nombra «Quien calcula no aprueba», que no tiene valor de fábrica y la semilla trae apagada.
  assert.deepEqual((await leerPeriodo(p2.id)).cuatro_ojos.apagadas.map(x => x.regla), ['separar_calculo_y_aprobacion']);

  // La ficha de EMP-06 queda vinculada a la cuenta de Finanzas.
  await owner.query('UPDATE staff_members SET user_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, P['EMP-06'], USERS.finanzas]);
  try {
    let r = await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: await revisionDe(p2.id), staff_id: P['EMP-06'], monto: '500.00', motivo: 'Bono a mí mismo'});
    assert.deepEqual([r.status, r.body.code], [409, 'AUTOAJUSTE_NO_PERMITIDO'], 'nadie registra un ajuste a su propia ficha');
    r = await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: await revisionDe(p2.id), staff_id: P['EMP-05'], monto: '12.50', motivo: 'Cobertura de turno (prueba)'});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    // AUD-08: el periodo aprobado no se edita; su corrección es un ajuste aquí que señala el periodo que corrige.
    r = await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: await revisionDe(p2.id), staff_id: P['EMP-01'], monto: '-3.00',
      motivo: 'Corrige una tarifa mal aplicada (prueba)', corrige_periodo_id: p.id});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const ajusteOp = r.key;
    r = await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: await revisionDe(p2.id), staff_id: P['EMP-01'], monto: '1.00', motivo: 'x', corrige_periodo_id: p2.id});
    assert.deepEqual([r.status, r.body.code], [422, 'CORRECCION_INVALIDA'], 'solo se corrige un periodo aprobado anterior');
    const emp1 = (await http.get(S.finanzas, `${url}/empleados/${P['EMP-01']}`)).body;
    assert.deepEqual(emp1.ajustes.find(a => a.monto === '-3.0000').corrige, {period_code: p.period_code, etiqueta: p.etiqueta});
    assert.equal((await auditoria(ajusteOp, 'ajuste_registrado')).corrige, p.period_code);

    // Quien registró ajustes no aprueba; aprueba otra persona.
    r = await http.post(S.finanzas, `${url}/revision`, {expected_revision: await revisionDe(p2.id)});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await http.post(S.finanzas, `${url}/aprobacion`, {expected_revision: r.body.revision});
    assert.deepEqual([r.status, r.body.code], [409, 'SEGREGACION_FUNCIONES']);
    assert.match(r.body.message, /ajuste/);
    r = await http.post(S.recepcion, `${url}/aprobacion`, {expected_revision: await revisionDe(p2.id)});
    assert.equal(r.status, 200, JSON.stringify(r.body));

    // Quien aprobó no paga; paga otra persona, en centavos.
    r = await http.post(S.recepcion, `${url}/pagos`, {expected_revision: await revisionDe(p2.id), staff_ids: [P['EMP-05']], metodo: 'efectivo'});
    assert.deepEqual([r.status, r.body.code], [409, 'SEGREGACION_FUNCIONES']);
    const total05 = (await http.get(S.finanzas, `${url}/empleados/${P['EMP-05']}`)).body.total;
    r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: await revisionDe(p2.id), staff_ids: [P['EMP-05']], metodo: 'efectivo'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const pago1 = r.body.pagos[0];
    assert.equal(pago1.amount, total05);
    assert.match(pago1.amount, ESCALA2);
    const pagoId = (await http.get(S.finanzas, `${url}/empleados/${P['EMP-05']}`)).body.pago.id;

    // AUD-08: el reverso pide motivo y lo autoriza una persona distinta de quien registró el pago.
    const reverso = id => `${url}/pagos/${id}/reverso`;
    r = await http.post(S.finanzas, reverso(pagoId), {expected_revision: await revisionDe(p2.id), motivo: 'Pagué de más'});
    assert.deepEqual([r.status, r.body.code], [409, 'SEGREGACION_FUNCIONES']);
    r = await http.post(S.recepcion, reverso(pagoId), {expected_revision: await revisionDe(p2.id), motivo: ''});
    assert.equal(r.status, 400, 'el motivo es obligatorio');
    assert.equal((await http.post(S.coordinador, reverso(pagoId), {expected_revision: await revisionDe(p2.id), motivo: 'x'})).status, 403);
    r = await http.post(S.recepcion, reverso(pagoId), {expected_revision: await revisionDe(p2.id), motivo: 'Se registró en efectivo, se pagó por transferencia (prueba)'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.folio, r.body.status], [pago1.folio, 'aprobado']);
    const reversoOp = r.key;
    let emp5 = (await http.get(S.finanzas, `${url}/empleados/${P['EMP-05']}`)).body;
    assert.deepEqual([emp5.pago, emp5.estado, emp5.acciones.pagar, emp5.pagos_reversados.map(x => x.folio)], [null, 'aprobado', true, [pago1.folio]]);
    assert.equal(emp5.pagos_reversados[0].motivo, 'Se registró en efectivo, se pagó por transferencia (prueba)');
    r = await http.post(S.recepcion, reverso(pagoId), {expected_revision: await revisionDe(p2.id), motivo: 'Otra vez'});
    assert.deepEqual([r.status, r.body.code], [409, 'PAGO_REVERSADO']);
    const auditReverso = await auditoria(reversoOp, 'pago_reversado');
    assert.deepEqual([auditReverso.folio, auditReverso.monto, auditReverso.excepciones_cuatro_ojos], [pago1.folio, pago1.amount, undefined]);
    const historial = (await http.get(S.recepcion, `/api/v1/nomina/pagos?periodo=${p2.id}`)).body.items;
    assert.equal(historial.find(x => x.folio === pago1.folio).reversado.motivo, 'Se registró en efectivo, se pagó por transferencia (prueba)');
    // Se registra el pago correcto: folio nuevo, mismo importe aprobado.
    r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: await revisionDe(p2.id), staff_ids: [P['EMP-05']], metodo: 'transferencia', referencia: 'SPEI-062'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.notEqual(r.body.pagos[0].folio, pago1.folio);
    assert.equal(r.body.pagos[0].amount, pago1.amount);

    // En la base: un solo pago vigente por empleado y periodo, importes en centavos, el pago no cambia y su reverso no se deshace.
    await enTransaccion(owner, async c => {
      await assert.rejects(c.query(`INSERT INTO payroll_payments(laboratory_id,id,period_id,staff_id,amount,paid_on,method,recorded_by,operation_id)
        SELECT laboratory_id,gen_random_uuid(),period_id,staff_id,amount,paid_on,method,recorded_by,operation_id FROM payroll_payments
        WHERE laboratory_id=$1 AND period_id=$2 AND staff_id=$3 AND reversed_at IS NULL`, [lab, p2.id, P['EMP-05']]), /payroll_payments_vigente/);
    });
    await enTransaccion(owner, async c => {
      await assert.rejects(c.query(`INSERT INTO payroll_payments(laboratory_id,id,period_id,staff_id,amount,paid_on,method,recorded_by,operation_id)
        SELECT laboratory_id,gen_random_uuid(),period_id,$3,10.005,paid_on,method,recorded_by,operation_id FROM payroll_payments
        WHERE laboratory_id=$1 AND period_id=$2 LIMIT 1`, [lab, p2.id, P['EMP-07']]), /payroll_payments_centavos/);
    });
    await enTransaccion(owner, async c => {
      await assert.rejects(c.query('UPDATE payroll_payments SET amount=1 WHERE laboratory_id=$1 AND period_id=$2 AND reversed_at IS NULL', [lab, p2.id]), /PAGO_INMUTABLE/);
    });
    await enTransaccion(owner, async c => {
      await assert.rejects(c.query('UPDATE payroll_payments SET reversed_at=NULL,reversed_by=NULL,reversal_reason=NULL,reversal_operation_id=NULL WHERE laboratory_id=$1 AND id=$2',
        [lab, pagoId]), /PAGO_INMUTABLE/);
    });
    await enTransaccion(owner, async c => {
      await assert.rejects(c.query('DELETE FROM payroll_payments WHERE laboratory_id=$1 AND id=$2', [lab, pagoId]), /not deleted/);
    });

    // Pagar a todos deja el periodo pagado; reversar un pago lo devuelve a aprobado.
    r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: await revisionDe(p2.id), metodo: 'transferencia'});
    assert.deepEqual([r.status, r.body.status], [200, 'pagado'], JSON.stringify(r.body));
    let pago5 = (await http.get(S.finanzas, `${url}/empleados/${P['EMP-05']}`)).body.pago;
    r = await http.post(S.recepcion, reverso(pago5.id), {expected_revision: await revisionDe(p2.id), motivo: 'Referencia equivocada (prueba)'});
    assert.deepEqual([r.status, r.body.status], [200, 'aprobado'], JSON.stringify(r.body));
    assert.equal((await leerPeriodo(p2.id)).periodo.pagado_en, null);

    // El laboratorio sin dos personas apaga una regla: con motivo (bitácora) y cada operación que la usa lo deja escrito.
    const motivo = 'Prueba AUD-09: el laboratorio tiene una sola persona para la nómina';
    const apagada = await guardarAjuste('nomina.politica', x => ({...x, separar_pago_y_reverso: false}), motivo);
    const cfgAudit = (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='configuracion_guardada'",
      [lab, apagada.operation_id])).rows[0].data;
    assert.deepEqual([cfgAudit.scope, cfgAudit.reason], ['nomina.politica', motivo]);
    try {
      const estado = (await leerPeriodo(p2.id)).cuatro_ojos;
      assert.deepEqual([estado.apagadas.map(x => x.regla), estado.motivo, estado.revision], [['separar_pago_y_reverso', 'separar_calculo_y_aprobacion'], motivo, apagada.revision]);
      r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: await revisionDe(p2.id), staff_ids: [P['EMP-05']], metodo: 'transferencia'});
      assert.deepEqual([r.status, r.body.status], [200, 'pagado'], JSON.stringify(r.body));
      pago5 = (await http.get(S.finanzas, `${url}/empleados/${P['EMP-05']}`)).body.pago;
      r = await http.post(S.finanzas, reverso(pago5.id), {expected_revision: await revisionDe(p2.id), motivo: 'Me equivoqué de cuenta (prueba)'});
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.match((await auditoria(r.key, 'pago_reversado')).excepciones_cuatro_ojos,
        new RegExp(`separar_pago_y_reverso \\(política rev\\. ${apagada.revision}, apagada por .+ el .+: ${motivo}\\)`));
    } finally {
      await guardarAjuste('nomina.politica', x => ({...x, separar_pago_y_reverso: true}), 'Fin de la prueba AUD-09');
    }
    r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: await revisionDe(p2.id), staff_ids: [P['EMP-05']], metodo: 'transferencia'});
    assert.deepEqual([r.status, r.body.status], [200, 'pagado'], JSON.stringify(r.body));
    assert.equal((await leerPeriodo(p2.id)).periodo.pagos_reversados, 3);
  } finally {
    await owner.query('UPDATE staff_members SET user_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, P['EMP-06']]);
  }
});

test('R21 / R28 (AUD-09): el aviso y la auditoría de una regla de cuatro ojos apagada citan la versión de la política que la apagó, no la vigente', async () => {
  const p2 = IDS.siguiente;
  const url = `/api/v1/nomina/periodos/${p2.id}`;
  const nombre = async id => (await owner.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].display_name;
  const admin = await nombre(USERS.admin);
  const politica = async () => (await http.get(S.admin, '/api/v1/configuracion/ajustes/nomina.politica')).body;
  const fechaDe = async revision => (await politica()).versiones.find(v => v.revision === revision).created_at;
  const original = (await politica()).payload;
  const M1 = 'Prueba R21: una sola persona reversa los pagos';
  const M2 = 'Prueba R21: ya no se paga en efectivo';
  const M3 = 'Prueba R21: una sola persona aprueba y paga';
  // AUD-46: «Quien calcula no aprueba» (la semilla la trae apagada) también se lista, con la versión que la apagó; las ediciones de
  // abajo no la tocan, así que conserva su versión, su autor y su motivo.
  const calculo = (await leerPeriodo(p2.id)).cuatro_ojos.apagadas.find(x => x.regla === 'separar_calculo_y_aprobacion');
  assert.deepEqual([calculo?.etiqueta, original.separar_calculo_y_aprobacion], ['Quien calcula no aprueba', false]);
  try {
    // Administración apaga «el reverso lo autoriza otra persona»; después Finanzas («Pagos y costos» y finanzas.configurar)
    // cambia solo los métodos de pago: la regla sigue apagada y la apagó Administración, con su motivo, en su versión.
    const apagada = await guardarAjuste('nomina.politica', x => ({...x, separar_pago_y_reverso: false}), M1);
    const cur = await http.get(S.finanzas, '/api/v1/configuracion/ajustes/nomina.politica');
    let r = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/nomina.politica', {expected_revision: cur.body.revision,
      payload: {...cur.body.payload, metodos_pago: ['transferencia']}, reason: M2});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.notEqual(r.body.revision, apagada.revision);
    const reverso = {regla: 'separar_pago_y_reverso', etiqueta: 'El reverso de un pago lo autoriza otra persona', revision: apagada.revision,
      desde: await fechaDe(apagada.revision), por: admin, motivo: M1};
    let estado = (await leerPeriodo(p2.id)).cuatro_ojos;
    assert.deepEqual([estado.revision, estado.desde, estado.por, estado.motivo], [reverso.revision, reverso.desde, admin, M1], 'el aviso cita la versión que la apagó');
    assert.deepEqual(estado.apagadas, [reverso, calculo]);
    // Una operación que se apoya en la regla apagada (Finanzas reversa el pago que ella misma registró) cita esa versión.
    const pago = (await http.get(S.finanzas, `${url}/empleados/${P['EMP-05']}`)).body.pago;
    r = await http.post(S.finanzas, `${url}/pagos/${pago.id}/reverso`, {expected_revision: await revisionDe(p2.id), motivo: 'Referencia equivocada (prueba R21)'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await auditoria(r.key, 'pago_reversado')).excepciones_cuatro_ojos,
      `separar_pago_y_reverso (política rev. ${apagada.revision}, apagada por ${admin} el ${reverso.desde}: ${M1})`);
    r = await http.post(S.finanzas, `${url}/pagos`, {expected_revision: await revisionDe(p2.id), staff_ids: [P['EMP-05']], metodo: 'transferencia'});
    assert.deepEqual([r.status, r.body.status], [200, 'pagado'], JSON.stringify(r.body));

    // Otra regla apagada en una versión posterior: cada una conserva su versión, su autor y su motivo. El aviso de una sola
    // línea (compatibilidad) da la última versión que apagó una regla.
    const apagada2 = await guardarAjuste('nomina.politica', x => ({...x, separar_aprobacion_y_pago: false}), M3);
    estado = (await leerPeriodo(p2.id)).cuatro_ojos;
    const pagoYAprobacion = {regla: 'separar_aprobacion_y_pago', etiqueta: 'Quien paga no es quien aprobó', revision: apagada2.revision,
      desde: await fechaDe(apagada2.revision), por: admin, motivo: M3};
    assert.deepEqual(estado.apagadas, [pagoYAprobacion, reverso, calculo]);
    assert.deepEqual([estado.revision, estado.motivo], [apagada2.revision, M3]);
  } finally {
    await guardarAjuste('nomina.politica', () => structuredClone(original), 'Fin de la prueba R21');
  }
  assert.deepEqual((await leerPeriodo(p2.id)).cuatro_ojos.apagadas.map(x => x.regla), ['separar_calculo_y_aprobacion']);

  // El tramo, con la función pura: la regla se atribuye a la versión en que pasó a false por última vez y sigue así hasta la
  // vigente; una clave ausente cuenta como encendida (AUD-09: las reglas vienen encendidas), salvo «Quien calcula no aprueba», que no
  // tiene valor de fábrica (AUD-32) y solo cuenta como encendida en true (AUD-46: aquí está apagada desde la primera versión).
  const v = (revision, payload) => ({revision, payload, en: `t${revision}`, actor: `autor ${revision}`, reason: `motivo ${revision}`});
  const desde = revision => ({revision, en: `t${revision}`, actor: `autor ${revision}`, reason: `motivo ${revision}`});
  const versiones = [v('1', {separar_pago_y_reverso: true}), v('2', {separar_pago_y_reverso: false}), v('3', {separar_pago_y_reverso: false, metodos_pago: ['efectivo']}),
    v('4', {}), v('5', {separar_pago_y_reverso: false}), v('6', {separar_pago_y_reverso: false, prohibir_autoajuste: false})];
  const calculoDesde1 = {separar_calculo_y_aprobacion: desde('1')};
  assert.deepEqual(nomina.apagadasDesde(versiones.slice(0, 3)), {separar_pago_y_reverso: desde('2'), ...calculoDesde1});
  assert.deepEqual(nomina.apagadasDesde(versiones.slice(0, 4)), calculoDesde1);
  assert.deepEqual(nomina.apagadasDesde(versiones), {separar_pago_y_reverso: desde('5'), prohibir_autoajuste: desde('6'), ...calculoDesde1});
  // Encendida en una versión y apagada en otra: el tramo empieza donde vuelve a false.
  assert.deepEqual(nomina.apagadasDesde([v('1', {separar_calculo_y_aprobacion: true}), v('2', {separar_calculo_y_aprobacion: false})]),
    {separar_calculo_y_aprobacion: desde('2')});
  assert.deepEqual(nomina.apagadasDesde([v('1', {separar_calculo_y_aprobacion: false}), v('2', {separar_calculo_y_aprobacion: true})]), {});
});

test('AUD-08: un periodo abierto se cancela con motivo (no cuenta para el traslape, libera sus participaciones); uno en revisión o aprobado no', async () => {
  const p2 = IDS.siguiente;
  // Una participación pagable aún sin liquidar (lo demás ya quedó liquidado en las pruebas anteriores).
  const u = await unidadNueva();
  await avanzar(u, participacion());
  const p3 = await abrirSiguiente('Fechas equivocadas (062)');
  const url = `/api/v1/nomina/periodos/${p3.id}`;
  // Con la regla apagada (una sola persona), el autoajuste procede y su auditoría lo dice.
  await owner.query('UPDATE staff_members SET user_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, P['EMP-06'], USERS.finanzas]);
  try {
    await guardarAjuste('nomina.politica', x => ({...x, prohibir_autoajuste: false}), 'Prueba AUD-09: una sola persona registra la nómina');
    const r = await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: await revisionDe(p3.id), staff_id: P['EMP-06'], monto: '20.00', motivo: 'Ajuste propio permitido (prueba)'});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match((await auditoria(r.key, 'ajuste_registrado')).excepciones_cuatro_ojos, /prohibir_autoajuste .*una sola persona registra la nómina/);
  } finally {
    await guardarAjuste('nomina.politica', x => ({...x, prohibir_autoajuste: true}), 'Fin de la prueba AUD-09');
    await owner.query('UPDATE staff_members SET user_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, P['EMP-06']]);
  }
  // Cancelar: Pagos y costos (nomina.aprobar), con motivo.
  assert.equal((await http.post(S.coordinador, `${url}/cancelacion`, {expected_revision: await revisionDe(p3.id), motivo: 'x'})).status, 403);
  assert.equal((await http.post(S.finanzas, `${url}/cancelacion`, {expected_revision: await revisionDe(p3.id), motivo: ''})).status, 400);
  let r = await http.post(S.finanzas, `${url}/cancelacion`, {expected_revision: await revisionDe(p3.id), motivo: 'Se abrió con fechas equivocadas (prueba)'});
  assert.deepEqual([r.status, r.body.status], [200, 'cancelado'], JSON.stringify(r.body));
  assert.deepEqual(await auditoria(r.key, 'periodo_cancelado'), {code: p3.code, desde: p3.desde, hasta: p3.hasta, motivo: 'Se abrió con fechas equivocadas (prueba)', ajustes_descartados: '1'});
  const det = await leerPeriodo(p3.id);
  assert.deepEqual([det.periodo.estado, det.periodo.motivo_cancelacion, det.acciones.cancelar, det.acciones.ajustar], ['cancelado', 'Se abrió con fechas equivocadas (prueba)', false, false]);
  assert.ok(det.empleados.length > 0 && det.empleados.every(e => e.estado === 'cancelado'), 'sus cortes no se pagan');
  r = await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: det.periodo.revision, staff_id: P['EMP-05'], monto: '1.00', motivo: 'x'});
  assert.deepEqual([r.status, r.body.code], [409, 'PERIODO_CERRADO']);
  r = await http.post(S.finanzas, `${url}/calculo`, {expected_revision: det.periodo.revision});
  assert.deepEqual([r.status, r.body.code], [409, 'PERIODO_NO_ABIERTO']);
  // Un cancelado no cuenta para el traslape: se abre el periodo correcto con las mismas fechas.
  const lista = (await http.get(S.finanzas, '/api/v1/nomina/periodos')).body;
  assert.deepEqual([lista.ultimo_hasta, lista.puede_abrir], [p2.hasta, true]);
  r = await http.post(S.finanzas, '/api/v1/nomina/periodos', {desde: p3.desde, hasta: p3.hasta, etiqueta: 'Periodo correcto (062)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const p4 = r.body.period_id;

  // Reglas de la cancelación con el dominio, en una transacción que se deshace: un periodo calculado se cancela y sus
  // participaciones entran al siguiente; uno en revisión no se cancela (se reabre antes).
  await enTransaccion(owner, async c => {
    const a = async command => ({actor: USERS.finanzas, operation: await operacion(c, config, {actor: USERS.finanzas, command})});
    const carga = id => cargarPeriodo(c, config, id, {bloquear: true});
    await calcularPeriodo(c, config, {...await a('calcularPeriodoNomina'), periodo: await carga(p4)});
    const antes = (await c.query(`SELECT participation_id FROM payroll_run_items i JOIN payroll_periods per ON (per.laboratory_id,per.id,per.current_run)=(i.laboratory_id,i.period_id,i.run)
      WHERE i.laboratory_id=$1 AND i.period_id=$2 AND i.outcome='pagable' ORDER BY 1`, [lab, p4])).rows.map(x => x.participation_id);
    assert.ok(antes.length > 0, 'el periodo calculado tiene participaciones pagables');
    await enviarRevision(c, config, {...await a('enviarPeriodoRevision'), periodo: await carga(p4)});
    await assert.rejects(cancelarPeriodo(c, config, {...await a('cancelarPeriodoNomina'), periodo: await carga(p4), motivo: 'x'}), e => e.status === 409 && e.code === 'TRANSICION_INVALIDA');
    await reabrirPeriodo(c, config, {periodo: await carga(p4)});
    await cancelarPeriodo(c, config, {...await a('cancelarPeriodoNomina'), periodo: await carga(p4), motivo: 'Prueba en transacción'});
    const p5 = await abrirPeriodo(c, config, {...await a('abrirPeriodoNomina'), desde: p3.desde, hasta: p3.hasta, etiqueta: 'Tras cancelar (transacción)'});
    await calcularPeriodo(c, config, {...await a('calcularPeriodoNomina'), periodo: await carga(p5.id)});
    const despues = (await c.query(`SELECT participation_id FROM payroll_run_items i JOIN payroll_periods per ON (per.laboratory_id,per.id,per.current_run)=(i.laboratory_id,i.period_id,i.run)
      WHERE i.laboratory_id=$1 AND i.period_id=$2 AND i.outcome='pagable' ORDER BY 1`, [lab, p5.id])).rows.map(x => x.participation_id);
    assert.deepEqual(despues, antes, 'lo del periodo cancelado queda libre para el correcto');
  });
  // La base: un periodo aprobado o pagado no se cancela.
  await enTransaccion(owner, async c => {
    await assert.rejects(c.query(`UPDATE payroll_periods SET status='cancelado',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason='x',cancel_operation_id=opened_operation,
      revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, p2.id, USERS.finanzas]), /transition not allowed/);
  });
  assert.equal((await leerPeriodo(p4)).periodo.estado, 'abierto', 'el periodo correcto queda abierto y sin cálculo');
});

test('H-89 / AUD-16: «Sin redondeo» ya no se acepta y ningún importe a pagar tiene más de 2 decimales con ninguna configuración válida', async () => {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/destajo.reglas_estacion')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: cur.revision, payload: {...cur.payload, redondeo: 'exacto'}, reason: 'prueba'});
  assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS']);
  // DAT-05 (R3): tarifa 123.45 × 1.15, colaborador al 33.3333 % con bono del 5.5 %: «exacto» daba 49.9252; ahora 49.93.
  const h = {...HECHO, units: '1', priority: 'alta', collaborators: [{staff_id: 'c', percent: '33.3333'}]};
  const c = await new pg.Pool(config.db).connect();
  try {
    let [e] = await conMontos(c, [evaluar(h, CFG({redondeo: 'exacto'}))]);
    assert.deepEqual(e.lines.map(l => [l.role, l.rounding]), [['responsable', 'centavo'], ['colaborador', 'centavo']]);
    assert.deepEqual([e.lines[1].gross, e.lines[1].amount], ['47.3225', '49.9300'], 'versión anterior con «exacto»: se paga al centavo');
    assert.ok(e.lines.every(l => ESCALA2.test(l.amount)), e.lines.map(l => l.amount).join(', '));
    for (const redondeo of ['centavo', 'entero', 'decena']) {
      [e] = await conMontos(c, [evaluar(h, CFG({redondeo}))]);
      assert.ok(e.lines.every(l => ESCALA2.test(l.amount)), `${redondeo}: ${e.lines.map(l => l.amount)}`);
    }
  } finally {c.release();}
  // La base: los tres importes con CHECK de centavos, y ningún pago, línea ni ajuste registrado con más de 2 decimales.
  const checks = (await owner.query(`SELECT conname FROM pg_constraint WHERE conname IN ('payroll_lines_centavos','payroll_adjustments_centavos','payroll_payments_centavos') ORDER BY 1`)).rows;
  assert.deepEqual(checks.map(x => x.conname), ['payroll_adjustments_centavos', 'payroll_lines_centavos', 'payroll_payments_centavos']);
  const fracciones = (await owner.query(`SELECT (SELECT count(*) FROM payroll_payments WHERE amount<>round(amount,2))::int AS pagos,
    (SELECT count(*) FROM payroll_lines WHERE amount<>round(amount,2))::int AS lineas,(SELECT count(*) FROM payroll_adjustments WHERE amount<>round(amount,2))::int AS ajustes`)).rows[0];
  assert.deepEqual(fracciones, {pagos: 0, lineas: 0, ajustes: 0});
  const abierto = (await http.get(S.finanzas, '/api/v1/nomina/periodos')).body.items.find(x => x.estado === 'abierto');
  await enTransaccion(owner, async cx => {
    await assert.rejects(cx.query(`INSERT INTO payroll_adjustments(laboratory_id,id,period_id,staff_id,amount,reason,created_by,operation_id)
      SELECT laboratory_id,gen_random_uuid(),$2,staff_id,1.234,'prueba',created_by,operation_id FROM payroll_adjustments WHERE laboratory_id=$1 LIMIT 1`, [lab, abierto.id]),
    /payroll_adjustments_centavos/);
  });
});

test('R31 (AUD-08, migración 063): la base solo admite un pago que nace vigente y un periodo que nace abierto, aunque el código fallara', async () => {
  const p = IDS.aprobado;
  assert.equal((await leerPeriodo(p.id)).periodo.estado, 'aprobado', 'periodo aprobado con pagos pendientes');
  const op = (await owner.query('SELECT opened_by AS actor,opened_operation AS operacion FROM payroll_periods WHERE laboratory_id=$1 AND id=$2', [lab, p.id])).rows[0];
  const desde = await diaMas((await http.get(S.finanzas, '/api/v1/nomina/periodos')).body.ultimo_hasta, 400);
  const api = new pg.Pool(config.db);
  try {
    // El runtime conserva su INSERT de 025: un pago registrado ya reversado (con fecha futura, como el que devolvería un
    // periodo pagado a aprobado sin reverso real) no entra, ni uno con un solo dato del reverso.
    for (const [cols, vals] of [['reversed_at,reversed_by,reversal_reason,reversal_operation_id', "clock_timestamp()+interval '1 day',$4,'Reverso sin pago (prueba R31)',$5"],
      ['reversal_reason', "'Solo el motivo (prueba R31)'"]]) {
      await enTransaccion(api, async c => {
        await assert.rejects(c.query(`INSERT INTO payroll_payments(laboratory_id,id,period_id,staff_id,amount,paid_on,method,recorded_by,operation_id,${cols})
          VALUES($1,gen_random_uuid(),$2,$3,10,current_date,'efectivo',$4,$5,${vals})`, [lab, p.id, P['EMP-07'], op.actor, op.operacion]), /PAGO_NACE_VIGENTE/);
      });
    }
    // Ni un periodo registrado ya cancelado. (Lo que hacen los comandos —abrir un periodo y registrar un pago vigente— lo
    // ejercitan las pruebas anteriores con la 063 aplicada.)
    await enTransaccion(api, async c => {
      await assert.rejects(c.query(`INSERT INTO payroll_periods(laboratory_id,id,label,starts_on,ends_on,status,opened_by,opened_operation,cancelled_at,cancelled_by,
        cancel_reason,cancel_operation_id) VALUES($1,gen_random_uuid(),'Nace cancelado (prueba R31)',$2,$2,'cancelado',$3,$4,clock_timestamp(),$3,'Prueba R31',$4)`,
      [lab, desde, op.actor, op.operacion]), /PERIODO_NACE_ABIERTO/);
    });
  } finally {await api.end();}
  // El contrato de privilegios (src/privilegios/063) exige las dos guardas: sin ellas, migrar, sembrar y arrancar se detienen.
  await enTransaccion(owner, async c => {
    const role = (await c.query('SELECT oid FROM pg_roles WHERE rolname=$1', [config.db.user])).rows[0].oid;
    assert.deepEqual((await runtimePrivilegeDrift(c, role)).triggers, []);
    await c.query('ALTER TABLE public.payroll_payments DISABLE TRIGGER guard_payroll_payment_insert');
    await c.query('ALTER TABLE public.payroll_periods DISABLE TRIGGER guard_payroll_period_insert');
    assert.deepEqual((await runtimePrivilegeDrift(c, role)).triggers, ['payroll_payments:guard_payroll_payment_insert', 'payroll_periods:guard_payroll_period_insert']);
  });
});
