import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// Módulo Dentistas (CRM) contra PostgreSQL real: lecturas con permiso del módulo, economía solo con permiso, alta y
// edición de clínicas y doctores por las funciones controladas crm_*, transiciones configuradas (repetidas en la base),
// contactos, portal (vista previa interna), vínculos N:M sin transferir órdenes, notas/alertas append-only, archivos,
// historial y estadísticas derivados. Las pruebas crean sus propios datos y no dependen del orden ni de conteos globales.
let app, http;
const S = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'lectura', 'finanzas', 'tecnico', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const lab = config.labId;
const sufijo = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const clientePorCodigo = async code => (await owner.query('SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].customer_id;
const dentistaPorCodigo = async code => (await owner.query('SELECT dentist_id FROM dentist_profiles WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].dentist_id;
const altaClinica = (extra = {}) => ({nombre: `Clínica de prueba ${sufijo()} · SINTÉTICA`, codigo: `TST-${sufijo()}`, estado: 'prospecto',
  telefono: '+52 00 0000 9999', email: 'prueba@example.invalid', horario: 'Lun–Vie 09:00–17:00', direccion: 'Dirección de ensayo 99', canales: ['email'],
  contactos: [{nombre: 'Contacto de prueba', rol: 'Recepción', email: 'recepcion@example.invalid'}],
  portal: {visibilidad: ['ordenes'], quien_crea: 'dentistas', quien_aprueba: 'laboratorio'}, ...extra});
async function crearClinica(who = S.recepcion, extra = {}) {
  const r = await http.post(who, '/api/v1/dentistas/clientes', altaClinica(extra));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.customer_id;
}
const detalleCliente = async (id, who = S.recepcion) => {
  const r = await http.get(who, `/api/v1/dentistas/clientes/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

test('lecturas: 401 sin sesión, 403 sin dentistas.leer, 400 y 404 con permiso', async () => {
  const cl = await clientePorCodigo('CLN-001'), doc = await dentistaPorCodigo('DOC-001');
  const rutas = ['/api/v1/dentistas/resumen', '/api/v1/dentistas/opciones', '/api/v1/dentistas/clientes', `/api/v1/dentistas/clientes/${cl}`,
    `/api/v1/dentistas/clientes/${cl}/portal`, '/api/v1/dentistas/doctores', `/api/v1/dentistas/doctores/${doc}`, '/api/v1/dentistas/historial',
    '/api/v1/dentistas/estadisticas', '/api/v1/dentistas/notas', '/api/v1/dentistas/archivos'];
  for (const url of rutas) {
    const anon = await app.inject({url});
    assert.equal(anon.statusCode, 401, url);
    assert.equal((await http.get(S.tecnico, url)).status, 403, `técnico no lee ${url}`);
    assert.equal((await http.get(S.recepcion, url)).status, 200, `recepción lee ${url}`);
  }
  assert.equal((await http.get(S.tecnico, '/api/v1/dentistas/estado-cuenta')).status, 403);
  assert.equal((await http.get(S.recepcion, '/api/v1/dentistas/clientes/no-es-uuid')).status, 400);
  assert.equal((await http.get(S.recepcion, `/api/v1/dentistas/clientes/${randomUUID()}`)).status, 404);
  assert.equal((await http.get(S.recepcion, `/api/v1/dentistas/doctores/${randomUUID()}`)).status, 404);
  assert.equal((await http.get(S.recepcion, '/api/v1/dentistas/clientes?estado=desconocido')).status, 400);
  assert.equal((await http.get(S.recepcion, '/api/v1/dentistas/historial?limit=0')).status, 400);
  const indep = await clientePorCodigo('IND-009');
  const r = await http.get(S.recepcion, `/api/v1/dentistas/clientes/${indep}/portal`);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'NO_ES_CLINICA');
});

test('economía: importes solo con ordenes.economia o finanzas.leer y cuadrados con CxC', async () => {
  const sin = await http.get(S.recepcion, '/api/v1/dentistas/resumen');
  assert.equal(sin.body.economia.visible, false);
  assert.ok(!('saldo' in sin.body.economia));
  // PRU-12: cada lista trae elementos; si no, «ninguno lleva importes» no probaría nada.
  assert.ok(sin.body.top_doctores.length > 0 && sin.body.top_doctores.every(t => !('facturado_anio' in t)));
  const lista = await http.get(S.recepcion, '/api/v1/dentistas/clientes');
  assert.ok(lista.body.items.length > 0 && lista.body.items.every(i => i.economia.visible === false && !('saldo' in i.economia)));
  const docs = await http.get(S.recepcion, '/api/v1/dentistas/doctores');
  assert.ok(docs.body.items.length > 0 && docs.body.items.every(i => i.economia.visible === false && !('facturado_anio' in i.economia)));
  assert.equal((await http.get(S.recepcion, '/api/v1/dentistas/estado-cuenta')).status, 403);
  assert.equal((await http.get(S.recepcion, `/api/v1/dentistas/estado-cuenta/clientes/${await clientePorCodigo('CLN-001')}`)).status, 403);

  const total = (await owner.query(`SELECT coalesce(sum(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
    -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0)),0)::numeric(14,2)::text AS saldo
    FROM charges ch WHERE ch.laboratory_id=$1`, [lab])).rows[0].saldo;
  for (const who of [S.lectura, S.finanzas, S.admin]) {
    const r = await http.get(who, '/api/v1/dentistas/estado-cuenta');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.kpis.saldo, total, 'saldo por cobrar = Σ cargos − aplicaciones − notas de crédito');
  }
  const con = await http.get(S.lectura, '/api/v1/dentistas/resumen');
  assert.equal(con.body.economia.visible, true);
  assert.equal(con.body.economia.saldo, total);

  const cl = await clientePorCodigo('CLN-001');
  const esperado = (await owner.query(`SELECT coalesce(sum(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
    -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0)),0)::numeric(14,2)::text AS saldo
    FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2`, [lab, cl])).rows[0].saldo;
  const det = await detalleCliente(cl, S.finanzas);
  assert.equal(det.economia.visible, true);
  assert.equal(det.economia.saldo, esperado);
  const detSin = await detalleCliente(cl, S.recepcion);
  assert.deepEqual(detSin.economia, {visible: false});
  assert.deepEqual(detSin.condiciones, {visible: false});
  const cuenta = await http.get(S.finanzas, `/api/v1/dentistas/estado-cuenta/clientes/${cl}`);
  assert.equal(cuenta.status, 200);
  assert.equal(cuenta.body.resumen.saldo, esperado);
  assert.ok(cuenta.body.movimientos.some(m => m.tipo === 'cargo') && cuenta.body.movimientos.every(m => /^\d{4}-\d{2}-\d{2}$/.test(m.fecha)));

  // Vista previa del portal: la economía exige que la clínica la tenga habilitada Y que quien consulta tenga permiso.
  const pSin = await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cl}/portal`);
  const visibilidadActual = (await owner.query('SELECT visibility FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2', [lab, cl])).rows[0].visibility;
  assert.equal(pSin.body.ve.estado_cuenta, visibilidadActual.includes('estado_cuenta'));
  assert.equal(pSin.body.cuenta_visible, false);
  assert.equal(pSin.body.cuenta, null);
  assert.ok(pSin.body.ordenes.length && pSin.body.ordenes.every(o => !('monto' in o) && !('saldo' in o)));
  // Caso positivo propio: otros archivos pueden cambiar la política de la clínica sembrada.
  const clConCuenta = await crearClinica(S.admin, {estado: 'activo', portal: {visibilidad: ['ordenes', 'estado_cuenta'], quien_crea: 'dentistas', quien_aprueba: 'laboratorio'}});
  const previaSin = await http.get(S.recepcion, `/api/v1/dentistas/clientes/${clConCuenta}/portal`);
  assert.equal(previaSin.body.ve.estado_cuenta, true);
  assert.equal(previaSin.body.cuenta_visible, false);
  assert.equal(previaSin.body.cuenta, null);
  const pCon = await http.get(S.lectura, `/api/v1/dentistas/clientes/${clConCuenta}/portal`);
  assert.equal(pCon.body.cuenta_visible, true);
  assert.equal(pCon.body.cuenta.saldo, '0.00');
  const doc = await dentistaPorCodigo('DOC-001');
  assert.deepEqual((await http.get(S.recepcion, `/api/v1/dentistas/doctores/${doc}`)).body.economia, {visible: false});
  assert.equal((await http.get(S.lectura, `/api/v1/dentistas/doctores/${doc}`)).body.economia.visible, true);
});

test('alta de clínica: persistencia completa, idempotencia, permisos y validaciones del servidor', async () => {
  // R-30: el dentista de esta alta no debe conservar otro vínculo activo.
  const nuevoDoctor = await http.post(S.recepcion, '/api/v1/dentistas/doctores', {nombre: `Dr. Alta clínica ${sufijo()} · SINTÉTICO`});
  assert.equal(nuevoDoctor.status, 201, JSON.stringify(nuevoDoctor.body));
  const doc9 = nuevoDoctor.body.dentist_id;
  const body = altaClinica({dentistas: [doc9], responsable: {nombre: 'Responsable financiero de prueba', rol: 'Pagos', email: 'pagos@example.invalid'},
    portal: {visibilidad: ['ordenes', 'historial'], quien_crea: 'ambos', quien_aprueba: 'laboratorio'}});
  assert.equal((await http.post(S.tecnico, '/api/v1/dentistas/clientes', body)).status, 403);
  assert.equal((await http.post(S.lectura, '/api/v1/dentistas/clientes', body)).status, 403, 'sin dentistas.gestionar');
  const conCondiciones = await http.post(S.recepcion, '/api/v1/dentistas/clientes', {...body, condiciones: {lista_precios_id: null, dias_credito: 10, limite_credito: '100.00'}});
  assert.equal(conCondiciones.status, 403, 'las condiciones comerciales exigen permiso de economía');
  assert.equal((await http.post(S.recepcion, '/api/v1/dentistas/clientes', {...body, email: 'no-es-correo'})).status, 400);
  assert.equal((await http.post(S.recepcion, '/api/v1/dentistas/clientes', {...body, nombre: '   '})).status, 400);
  const sus = await http.post(S.recepcion, '/api/v1/dentistas/clientes', {...body, estado: 'suspendido'});
  assert.equal(sus.status, 422);
  assert.equal(sus.body.code, 'ESTADO_INICIAL_NO_PERMITIDO');
  const fantasma = await http.post(S.recepcion, '/api/v1/dentistas/clientes', {...body, codigo: `TST-${sufijo()}`, dentistas: [randomUUID()]});
  assert.equal(fantasma.status, 422);

  const r = await http.post(S.recepcion, '/api/v1/dentistas/clientes', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.customer_id;
  assert.equal(r.body.codigo, body.codigo);
  const replay = await http.post(S.recepcion, '/api/v1/dentistas/clientes', body, {key: r.key});
  assert.equal(replay.status, 201);
  assert.deepEqual(replay.body, r.body, 'misma clave y cuerpo: mismo acuse, sin duplicar');
  const otra = await http.post(S.recepcion, '/api/v1/dentistas/clientes', {...body, nombre: `${body.nombre} (otra)`}, {key: r.key});
  assert.equal(otra.status, 409);
  assert.equal(otra.body.code, 'OPERACION_REUTILIZADA');
  const dup = await http.post(S.recepcion, '/api/v1/dentistas/clientes', {...body, nombre: `${body.nombre} B`});
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'CODIGO_DUPLICADO');
  // Pendiente 4 (David, 2026-10-22, «Unifica»): la misma regla de la importación; el nombre no se repite, sin acentos ni mayúsculas.
  const mismoNombre = await http.post(S.recepcion, '/api/v1/dentistas/clientes',
    {...body, codigo: `TST-${sufijo()}`, nombre: body.nombre.toUpperCase().replace('Clínica', 'CLINICA')});
  assert.equal(mismoNombre.status, 409, JSON.stringify(mismoNombre.body));
  assert.equal(mismoNombre.body.code, 'NOMBRE_DUPLICADO');
  const otraClinica = await http.post(S.recepcion, '/api/v1/dentistas/clientes', altaClinica());
  assert.equal(otraClinica.status, 201, JSON.stringify(otraClinica.body));
  const detOtra = await detalleCliente(otraClinica.body.customer_id);
  const renombre = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${otraClinica.body.customer_id}`, {nombre: body.nombre, codigo: detOtra.codigo,
    razon_social: null, direccion: detOtra.direccion, telefono: detOtra.telefono, email: detOtra.email, horario: detOtra.horario, canales: ['email'],
    sede_id: null, zona: null, expected_revision: detOtra.revision});
  assert.equal(renombre.status, 409, JSON.stringify(renombre.body));
  assert.equal(renombre.body.code, 'NOMBRE_DUPLICADO', 'tampoco al editar');

  const db = (await owner.query(`SELECT cu.kind,cu.display_name,cu.active,cp.code,cp.status,cp.email,cp.preferred_channels,ps.visibility,ps.who_creates_orders,
      bc.name AS responsable,bc.is_billing,(SELECT count(*)::int FROM customer_contacts x WHERE x.laboratory_id=cu.laboratory_id AND x.customer_id=cu.id) AS contactos,
      (SELECT count(*)::int FROM customers y WHERE y.laboratory_id=cu.laboratory_id AND y.display_name=cu.display_name) AS mismos
    FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    JOIN customer_portal_settings ps ON (ps.laboratory_id,ps.customer_id)=(cu.laboratory_id,cu.id)
    LEFT JOIN customer_contacts bc ON (bc.laboratory_id,bc.id)=(ps.laboratory_id,ps.billing_contact_id) WHERE cu.laboratory_id=$1 AND cu.id=$2`, [lab, id])).rows[0];
  assert.deepEqual(db, {kind: 'clinic', display_name: body.nombre, active: true, code: body.codigo, status: 'prospecto', email: body.email, preferred_channels: ['email'],
    visibility: ['ordenes', 'historial'], who_creates_orders: 'ambos', responsable: 'Responsable financiero de prueba', is_billing: true, contactos: 2, mismos: 1});
  const link = (await owner.query('SELECT active FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3', [lab, id, doc9])).rows[0];
  assert.deepEqual(link, {active: true}, 'vínculo N:M creado por crm_set_dentist_link (el dentista sigue siendo independiente)');
  const audit = (await owner.query("SELECT action,data->>'estado' AS estado FROM audit_entries WHERE laboratory_id=$1 AND entity='cliente' AND entity_id=$2", [lab, id])).rows;
  assert.deepEqual(audit, [{action: 'cliente_creado', estado: 'prospecto'}]);
  const op = (await owner.query('SELECT command,status FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, r.key])).rows[0];
  assert.deepEqual(op, {command: 'guardarCliente', status: 'confirmed'});

  const det = await detalleCliente(id);
  assert.equal(det.estado, 'prospecto');
  assert.equal(det.contactos.length, 2);
  assert.deepEqual(det.doctores.map(d => d.id), [doc9]);
  assert.equal(det.portal.responsable_id, det.contactos.find(c => c.es_facturacion).id);

  // Con permiso de economía (Administración) se registran condiciones comerciales.
  const a = await http.post(S.admin, '/api/v1/dentistas/clientes', altaClinica({estado: 'activo', condiciones: {lista_precios_id: null, dias_credito: 20, limite_credito: '5000.50'}}));
  assert.equal(a.status, 201, JSON.stringify(a.body));
  const cond = (await owner.query('SELECT credit_days,credit_limit::text,status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2', [lab, a.body.customer_id])).rows[0];
  assert.deepEqual(cond, {credit_days: 20, credit_limit: '5000.50', status: 'activo'});
});

test('límite de crédito (H-22): hasta 2 decimales, como su columna numeric(14,2); un tercer decimal se rechaza sin redondear ni escribir', async () => {
  const condiciones = limite => ({lista_precios_id: null, dias_credito: 20, limite_credito: limite});
  const limiteDe = async id => (await owner.query('SELECT credit_limit::text AS l FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2', [lab, id])).rows[0].l;
  for (const limite of ['1234.565', '0.004', '100.0000']) {
    const body = altaClinica({estado: 'activo', condiciones: condiciones(limite)});
    const r = await http.post(S.admin, '/api/v1/dentistas/clientes', body);
    assert.equal(r.status, 400, `alta con límite ${limite}: ${JSON.stringify(r.body)}`);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM customers WHERE laboratory_id=$1 AND display_name=$2', [lab, body.nombre])).rows[0].n, 0, 'no se escribe nada');
  }
  const a = await http.post(S.admin, '/api/v1/dentistas/clientes', altaClinica({estado: 'activo', condiciones: condiciones('1234.56')}));
  assert.equal(a.status, 201, JSON.stringify(a.body));
  const id = a.body.customer_id;
  assert.equal(await limiteDe(id), '1234.56', 'se guarda lo capturado');
  // Edición con condiciones: la misma regla.
  const det = await detalleCliente(id, S.admin);
  const base = {nombre: det.nombre, codigo: det.codigo, razon_social: null, direccion: det.direccion, telefono: det.telefono, email: det.email, horario: det.horario,
    canales: ['email'], sede_id: null, zona: null, expected_revision: det.revision};
  let r = await http.post(S.admin, `/api/v1/dentistas/clientes/${id}`, {...base, condiciones: condiciones('999.995')});
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.equal(await limiteDe(id), '1234.56', 'el rechazo no toca el límite');
  r = await http.post(S.admin, `/api/v1/dentistas/clientes/${id}`, {...base, condiciones: condiciones('999.99')});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await limiteDe(id), '999.99');
});

test('edición y estado: revisión optimista, transiciones configuradas y regla repetida en la base', async () => {
  const id = await crearClinica();
  let det = await detalleCliente(id);
  const base = {nombre: det.nombre, codigo: det.codigo, razon_social: 'Razón social de prueba (ejemplo)', direccion: det.direccion, telefono: det.telefono,
    email: det.email, horario: det.horario, canales: ['email', 'whatsapp'], sede_id: null, zona: 'centro'};
  let r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}`, {...base, expected_revision: '7'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}`, {...base, nombre: `${det.nombre} (editada)`, expected_revision: det.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.revision, '2');
  const fila = (await owner.query(`SELECT cu.display_name,cp.legal_name,cp.zone_code,cp.preferred_channels FROM customers cu JOIN customer_profiles cp
    ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.id=$2`, [lab, id])).rows[0];
  assert.deepEqual(fila, {display_name: `${det.nombre} (editada)`, legal_name: 'Razón social de prueba (ejemplo)', zone_code: 'centro', preferred_channels: ['email', 'whatsapp']});
  assert.equal((await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}`, {...base, zona: 'inexistente', expected_revision: '2'})).status, 422);
  assert.equal((await http.post(S.lectura, `/api/v1/dentistas/clientes/${id}`, {...base, expected_revision: '2'})).status, 403);

  det = await detalleCliente(id);
  assert.equal((await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/estado`, {expected_revision: det.revision, estado: 'activo'})).status, 400, 'motivo obligatorio');
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/estado`, {expected_revision: det.revision, estado: 'suspendido', motivo: 'Prueba de transición no configurada'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'TRANSICION_INVALIDA', 'prospecto → suspendido no está en la configuración de ejemplo');
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/estado`, {expected_revision: det.revision, estado: 'activo', motivo: 'Primera orden acordada (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.estado_anterior, r.body.estado, r.body.revision], ['prospecto', 'activo', '3']);
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/estado`, {expected_revision: '3', estado: 'activo', motivo: 'Sin cambio (prueba)'});
  assert.equal(r.body.code, 'SIN_CAMBIO');
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/estado`, {expected_revision: '3', estado: 'prospecto', motivo: 'Regreso no permitido (prueba)'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'TRANSICION_INVALIDA');
  const aud = (await owner.query(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity='cliente' AND entity_id=$2 AND action='estado_cambiado'`, [lab, id])).rows;
  assert.deepEqual(aud.map(x => x.data), [{de: 'prospecto', a: 'activo', motivo: 'Primera orden acordada (prueba)'}]);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind='cliente.estado' AND entity_id=$2", [lab, id])).rows[0].n, 1);

  // La base repite la regla para el runtime: un UPDATE directo fuera de la configuración se rechaza.
  const runtime = poolRuntime(config);
  try {
    await assert.rejects(runtime.query("UPDATE customer_profiles SET status='prospecto',revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2", [lab, id]),
      /TRANSICION_INVALIDA/);
    // El runtime tampoco puede escribir customers (tabla protegida): solo por las funciones crm_*.
    await assert.rejects(runtime.query("UPDATE customers SET display_name='Directo' WHERE laboratory_id=$1 AND id=$2", [lab, id]));
  } finally {await runtime.end();}
});

test('contactos y portal: responsable financiero protegido y visibilidad aplicada en la vista previa', async () => {
  const id = await crearClinica();
  let r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/contactos`, {nombre: 'Pagos de prueba', rol: 'Pagos', es_facturacion: true, telefono: '+52 00 0000 0001'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const pagos = r.body.contact_id;
  assert.equal((await http.post(S.tecnico, `/api/v1/dentistas/clientes/${id}/contactos`, {nombre: 'X'})).status, 403);
  assert.equal((await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/contactos`, {nombre: ''})).status, 400);
  let det = await detalleCliente(id);
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/portal/configuracion`, {expected_revision: det.portal.revision,
    visibilidad: ['ordenes', 'estado_cuenta', 'alertas'], quien_crea: 'solo_clinica', quien_aprueba: 'ambos', responsable_id: pagos});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const otro = (await owner.query('SELECT id FROM customer_contacts WHERE laboratory_id=$1 AND customer_id<>$2 LIMIT 1', [lab, id])).rows[0].id;
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/portal/configuracion`, {expected_revision: r.body.revision,
    visibilidad: ['ordenes'], quien_crea: 'dentistas', quien_aprueba: 'laboratorio', responsable_id: otro});
  assert.equal(r.status, 422, 'el responsable debe ser contacto del mismo cliente');
  det = await detalleCliente(id);
  const c = det.contactos.find(x => x.id === pagos);
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/contactos/${pagos}`, {nombre: c.nombre, rol: c.rol, telefono: c.telefono, email: c.email,
    es_facturacion: true, es_principal: false, activo: false, expected_revision: c.revision});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'CONTACTO_RESPONSABLE');
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/contactos/${pagos}`, {nombre: 'Pagos (editado)', rol: c.rol, telefono: c.telefono, email: c.email,
    es_facturacion: true, es_principal: true, activo: true, expected_revision: '9'});
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${id}/contactos/${pagos}`, {nombre: 'Pagos (editado)', rol: c.rol, telefono: c.telefono, email: c.email,
    es_facturacion: true, es_principal: true, activo: true, expected_revision: c.revision});
  assert.equal(r.status, 200);
  assert.deepEqual((await owner.query('SELECT name,is_primary,revision::text FROM customer_contacts WHERE laboratory_id=$1 AND id=$2', [lab, pagos])).rows[0],
    {name: 'Pagos (editado)', is_primary: true, revision: '2'});

  // Vista previa del portal de una clínica real con historial: lo no habilitado no sale del servidor.
  const cl2 = await clientePorCodigo('CLN-002');
  const p0 = await http.get(S.lectura, `/api/v1/dentistas/clientes/${cl2}/portal`);
  assert.equal(p0.body.ve.historial, true);
  assert.ok(p0.body.ordenes.some(o => o.estado_general === 'entregada'));
  det = await detalleCliente(cl2);
  r = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${cl2}/portal/configuracion`, {expected_revision: det.portal.revision,
    visibilidad: ['ordenes'], quien_crea: det.portal.quien_crea, quien_aprueba: det.portal.quien_aprueba, responsable_id: det.portal.responsable_id});
  assert.equal(r.status, 200);
  try {
    const p1 = await http.get(S.lectura, `/api/v1/dentistas/clientes/${cl2}/portal`);
    assert.equal(p1.body.ve.historial, false);
    assert.ok(p1.body.ordenes.length > 0 && p1.body.ordenes.every(o => o.estado_general !== 'entregada'), 'sin «historial» no se proyectan entregadas');
    assert.equal(p1.body.cuenta, null, 'sin «estado_cuenta» no hay economía aunque quien consulta tenga permiso');
    assert.equal(p1.body.tipos, null);
    assert.deepEqual(p1.body.alertas, []);
  } finally {
    const cur = await detalleCliente(cl2);
    const back = await http.post(S.recepcion, `/api/v1/dentistas/clientes/${cl2}/portal/configuracion`, {expected_revision: cur.portal.revision,
      visibilidad: det.portal.visibilidad, quien_crea: det.portal.quien_crea, quien_aprueba: det.portal.quien_aprueba, responsable_id: det.portal.responsable_id});
    assert.equal(back.status, 200);
  }
});

test('R-30: mover el único vínculo activo, repetir sin cambio y conservar órdenes históricas', async () => {
  const id = await crearClinica();
  const doc3 = await dentistaPorCodigo('DOC-003'), cl2 = await clientePorCodigo('CLN-002');
  const antes = (await owner.query(`SELECT count(*)::int AS n FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND h.requesting_dentist_id=$3`, [lab, cl2, doc3])).rows[0].n;
  assert.equal((await http.post(S.tecnico, '/api/v1/dentistas/vinculos', {cliente_id: id, dentista_id: doc3, activo: true})).status, 403);
  let r;
  try {
    // No se intenta crear dos vínculos activos: la SPEC exige uno por dentista.
    r = await http.post(S.recepcion, '/api/v1/dentistas/vinculos', {cliente_id: cl2, dentista_id: doc3, activo: false});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.cambio, true);
    r = await http.post(S.recepcion, '/api/v1/dentistas/vinculos', {cliente_id: id, dentista_id: doc3, activo: true});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.cambio, true);
    r = await http.post(S.recepcion, '/api/v1/dentistas/vinculos', {cliente_id: id, dentista_id: doc3, activo: true});
    assert.equal(r.body.cambio, false);
    assert.deepEqual((await owner.query('SELECT active FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3', [lab, cl2, doc3])).rows[0], {active: false});
    const despues = (await owner.query(`SELECT count(*)::int AS n FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND h.requesting_dentist_id=$3`, [lab, cl2, doc3])).rows[0].n;
    assert.equal(despues, antes, 'las órdenes conservan su cliente responsable');
    const activos = (await http.get(S.recepcion, `/api/v1/dentistas/doctores/${doc3}`)).body.vinculos.filter(v => v.activo).map(v => v.cliente_id);
    assert.ok(activos.includes(id) && !activos.includes(cl2), 'la ficha refleja el vínculo nuevo y el desactivado');
  } finally {
    r = await http.post(S.recepcion, '/api/v1/dentistas/vinculos', {cliente_id: id, dentista_id: doc3, activo: false});
    assert.equal(r.status, 200);
    r = await http.post(S.recepcion, '/api/v1/dentistas/vinculos', {cliente_id: cl2, dentista_id: doc3, activo: true});
    assert.equal(r.status, 200);
  }
  // Una cuenta independiente pertenece a un solo dentista.
  const ind9 = await clientePorCodigo('IND-009');
  r = await http.post(S.recepcion, '/api/v1/dentistas/vinculos', {cliente_id: ind9, dentista_id: doc3, activo: true});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'CUENTA_INDEPENDIENTE_OCUPADA');
  assert.equal((await http.post(S.recepcion, '/api/v1/dentistas/vinculos', {cliente_id: randomUUID(), dentista_id: doc3, activo: true})).status, 404);
});

test('doctores: alta con cuenta independiente, edición, preferencias y política de independientes', async () => {
  const cl2 = await clientePorCodigo('CLN-002');
  const nombre = `Dra. Prueba ${sufijo()} · SINTÉTICA`, codigo = `TDOC-${sufijo()}`;
  const body = {nombre, codigo, especialidad: 'implantologia', telefono: '+52 00 0000 7777', email: 'doctora@example.invalid', canal: 'email', segmento: 'nuevo',
    clinicas: [], cuenta_independiente: {nombre: `Consultorio ${nombre}`, estado: 'activo'}};
  assert.equal((await http.post(S.tecnico, '/api/v1/dentistas/doctores', body)).status, 403);
  assert.equal((await http.post(S.recepcion, '/api/v1/dentistas/doctores', {...body, especialidad: 'cardiologia'})).status, 400);
  let r = await http.post(S.recepcion, '/api/v1/dentistas/doctores', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const {dentist_id: id, customer_id: cuenta} = r.body;
  const links = (await owner.query(`SELECT cu.kind,cd.active FROM customer_dentists cd JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
    WHERE cd.laboratory_id=$1 AND cd.dentist_id=$2 ORDER BY cu.kind`, [lab, id])).rows;
  assert.deepEqual(links, [{kind: 'independent_dentist', active: true}], 'R-30: una cuenta propia activa no coexiste con clínica activa');
  assert.deepEqual((await owner.query('SELECT display_name,active FROM dentists WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0], {display_name: nombre, active: true});
  assert.equal((await owner.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2', [lab, cuenta])).rows[0].status, 'activo');
  r = await http.post(S.recepcion, `/api/v1/dentistas/doctores/${id}/cuenta-independiente`, {nombre: 'Otra cuenta', estado: 'activo'});
  assert.equal(r.body.code, 'CUENTA_EXISTENTE');
  // Doctor existente sin cuenta propia: libera primero su clínica activa; la ficha histórica permanece.
  r = await http.post(S.recepcion, '/api/v1/dentistas/doctores', {nombre: `Dr. Sin cuenta ${sufijo()} · SINTÉTICO`, clinicas: [cl2]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.customer_id, null);
  const sinCuenta = r.body.dentist_id;
  r = await http.post(S.recepcion, '/api/v1/dentistas/vinculos', {cliente_id: cl2, dentista_id: sinCuenta, activo: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await http.post(S.recepcion, `/api/v1/dentistas/doctores/${sinCuenta}/cuenta-independiente`, {nombre: 'Consultorio propio', estado: 'suspendido'})).body.code,
    'ESTADO_INICIAL_NO_PERMITIDO');
  r = await http.post(S.recepcion, `/api/v1/dentistas/doctores/${sinCuenta}/cuenta-independiente`, {nombre: 'Consultorio propio (prueba)', estado: 'prospecto'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual((await owner.query(`SELECT cu.kind,cp.status,cd.active FROM customers cu JOIN customer_profiles cp ON cp.customer_id=cu.id
    JOIN customer_dentists cd ON cd.customer_id=cu.id AND cd.dentist_id=$2 WHERE cu.laboratory_id=$1 AND cu.id=$3`, [lab, sinCuenta, r.body.customer_id])).rows[0],
  {kind: 'independent_dentist', status: 'prospecto', active: true});

  let ficha = (await http.get(S.recepcion, `/api/v1/dentistas/doctores/${id}`)).body;
  const datos = {nombre: `${nombre} (editada)`, codigo, especialidad: 'prostodoncia', telefono: ficha.telefono, email: ficha.email, canal: 'whatsapp', segmento: 'b'};
  assert.equal((await http.post(S.recepcion, `/api/v1/dentistas/doctores/${id}`, {...datos, expected_revision: '5'})).body.code, 'REVISION_CAMBIO');
  r = await http.post(S.recepcion, `/api/v1/dentistas/doctores/${id}`, {...datos, expected_revision: ficha.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await owner.query('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].display_name, datos.nombre);
  const prefs = {tecnicas: ['Coronas de zirconio (prueba)', 'Márgenes en chamfer'], entrega: {horario: 'Antes de 12:00', frecuencia: 'Diaria', via: 'Mensajería', observaciones: null},
    comunicacion: {horario: 'Vespertino', reportes: 'Por orden', copia: null}, canal: 'telefono'};
  r = await http.post(S.recepcion, `/api/v1/dentistas/doctores/${id}/preferencias`, {...prefs, expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fila = (await owner.query('SELECT preferences,preferred_channel,specialty,classification FROM dentist_profiles WHERE laboratory_id=$1 AND dentist_id=$2', [lab, id])).rows[0];
  assert.deepEqual(fila, {preferences: {tecnicas: prefs.tecnicas, entrega: prefs.entrega, comunicacion: prefs.comunicacion}, preferred_channel: 'telefono',
    specialty: 'prostodoncia', classification: 'b'});
  assert.equal((await http.post(S.recepcion, `/api/v1/dentistas/doctores/${id}/preferencias`, {...prefs, tecnicas: Array(21).fill('x'), expected_revision: '3'})).status, 400);

  // Dentista heredado sin perfil (revisión 0): la primera edición crea su ficha.
  const legado = (await owner.query(`SELECT d.id,d.display_name FROM dentists d LEFT JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id)
    WHERE d.laboratory_id=$1 AND dp.dentist_id IS NULL ORDER BY d.display_name LIMIT 1`, [lab])).rows[0];
  if (legado) {
    ficha = (await http.get(S.recepcion, `/api/v1/dentistas/doctores/${legado.id}`)).body;
    assert.equal(ficha.revision, '0');
    r = await http.post(S.recepcion, `/api/v1/dentistas/doctores/${legado.id}`, {nombre: legado.display_name, codigo: null, especialidad: 'general', telefono: null,
      email: null, canal: null, segmento: null, expected_revision: '0'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.revision, '1');
  }

  // La admisión de independientes es configuración: deshabilitada, el alta con cuenta propia se rechaza.
  const cfg = (await http.get(S.admin, '/api/v1/configuracion/ajustes/clientes.independientes')).body;
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/clientes.independientes', {expected_revision: cfg.revision,
    payload: {...cfg.payload, permitir_independientes: false}, reason: 'Prueba automática: deshabilitar independientes'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  try {
    r = await http.post(S.recepcion, '/api/v1/dentistas/doctores', {...body, codigo: `TDOC-${sufijo()}`});
    assert.equal(r.status, 422);
    assert.equal(r.body.code, 'OPCION_NO_DISPONIBLE');
    // «Aceptar doctores sin clínica» apagado: sin clínica ni cuenta propia tampoco se registra (nada escrito); con una clínica, sí.
    const sinClinica = `TDOC-${sufijo()}`;
    r = await http.post(S.recepcion, '/api/v1/dentistas/doctores', {...body, codigo: sinClinica, clinicas: [], cuenta_independiente: null});
    assert.equal(r.status, 422);
    assert.equal(r.body.code, 'OPCION_NO_DISPONIBLE');
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM dentist_profiles WHERE laboratory_id=$1 AND code=$2', [lab, sinClinica])).rows[0].n, 0);
    r = await http.post(S.recepcion, '/api/v1/dentistas/doctores', {...body, codigo: `TDOC-${sufijo()}`, clinicas: [cl2], cuenta_independiente: null});
    assert.equal(r.status, 201, JSON.stringify(r.body));
  } finally {
    const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/clientes.independientes')).body;
    r = await http.post(S.admin, '/api/v1/configuracion/ajustes/clientes.independientes', {expected_revision: cur.revision, payload: cfg.payload,
      reason: 'Prueba automática: restaurar valor previo'});
    assert.equal(r.status, 200);
  }
});

test('CX-09: cuenta propia de tipo «laboratorio»: solo segmenta (la ficha existe y no hay reglas comerciales propias) y se filtra aparte', async () => {
  const nombre = `Dr. Fresadora ${sufijo()} · SINTÉTICO`;
  const body = {nombre, codigo: `TLAB-${sufijo()}`, clinicas: [], cuenta_independiente: {nombre: `Laboratorio ${nombre}`, estado: 'activo', tipo: 'laboratorio'}};
  assert.equal((await http.post(S.recepcion, '/api/v1/dentistas/doctores', {...body, cuenta_independiente: {...body.cuenta_independiente, tipo: 'clinica'}})).status, 400);
  const antes = (await http.get(S.recepcion, '/api/v1/dentistas/resumen')).body;
  const r = await http.post(S.recepcion, '/api/v1/dentistas/doctores', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const cuenta = r.body.customer_id;
  assert.equal((await owner.query('SELECT kind FROM customers WHERE laboratory_id=$1 AND id=$2', [lab, cuenta])).rows[0].kind, 'laboratorio');
  // Decisión de David (2026-11-30): solo etiqueta; cuenta aparte en los indicadores y fuera de «independientes».
  const despues = (await http.get(S.recepcion, '/api/v1/dentistas/resumen')).body;
  assert.equal(despues.laboratorios, antes.laboratorios + 1);
  assert.equal(despues.independientes, antes.independientes, 'no se suma a independientes');
  assert.equal(despues.doctores.independientes, antes.doctores.independientes);
  const dInd = await http.get(S.recepcion, '/api/v1/dentistas/doctores?cliente=independientes&limit=100');
  assert.equal(dInd.status, 200);
  assert.ok(!JSON.stringify(dInd.body).includes(r.body.dentist_id), 'doctores independientes no incluye al del laboratorio');
  const hInd = await http.get(S.recepcion, '/api/v1/dentistas/historial?cliente=independientes&limit=100');
  assert.equal(hInd.status, 200);
  assert.ok(!JSON.stringify(hInd.body).includes(cuenta));
  const lab_ = await http.get(S.recepcion, '/api/v1/dentistas/clientes?tipo=laboratorio&limit=100');
  assert.equal(lab_.status, 200);
  assert.ok(lab_.body.items.some(x => x.id === cuenta && x.tipo === 'laboratorio'));
  assert.ok(lab_.body.items.every(x => x.tipo === 'laboratorio'));
  const clin = await http.get(S.recepcion, '/api/v1/dentistas/clientes?tipo=clinica&limit=100');
  assert.ok(!clin.body.items.some(x => x.id === cuenta), 'no aparece entre las clínicas');
});

test('notas y alertas: append-only, permiso dentistas.notas y resolución única', async () => {
  const id = await crearClinica();
  const doc = await dentistaPorCodigo('DOC-002');
  assert.equal((await http.post(S.lectura, '/api/v1/dentistas/notas', {entidad: 'cliente', entidad_id: id, tipo: 'nota', texto: 'Sin permiso'})).status, 403);
  assert.equal((await http.post(S.recepcion, '/api/v1/dentistas/notas', {entidad: 'cliente', entidad_id: id, tipo: 'alerta', texto: 'Sin severidad'})).status, 400);
  assert.equal((await http.post(S.recepcion, '/api/v1/dentistas/notas', {entidad: 'cliente', entidad_id: id, tipo: 'nota', severidad: 'info', texto: 'x'})).status, 400);
  assert.equal((await http.post(S.recepcion, '/api/v1/dentistas/notas', {entidad: 'dentista', entidad_id: randomUUID(), tipo: 'nota', texto: 'x'})).status, 404);
  let r = await http.post(S.recepcion, '/api/v1/dentistas/notas', {entidad: 'cliente', entidad_id: id, tipo: 'nota', texto: 'Prefiere entregas por la mañana (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const nota = r.body.note_id;
  r = await http.post(S.recepcion, '/api/v1/dentistas/notas', {entidad: 'dentista', entidad_id: doc, tipo: 'alerta', severidad: 'critica', texto: 'Confirmar tono antes de producir (prueba)'});
  assert.equal(r.status, 201);
  const alerta = r.body.note_id;
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind='dentistas.alerta' AND entity_id=$2", [lab, doc])).rows[0].n >= 1, true);
  const autor = (await owner.query('SELECT author_id,operation_id FROM crm_notes WHERE laboratory_id=$1 AND id=$2', [lab, nota])).rows[0];
  assert.equal(autor.author_id, S.recepcion.user, 'autor = usuario de la sesión, nunca del cuerpo');

  let lista = (await http.get(S.lectura, `/api/v1/dentistas/notas?entidad=dentista&entidad_id=${doc}&estado=abiertas`)).body;
  assert.ok(lista.items.some(n => n.id === alerta));
  assert.equal((await http.post(S.lectura, `/api/v1/dentistas/notas/${alerta}/resolucion`, {})).status, 403);
  r = await http.post(S.recepcion, `/api/v1/dentistas/notas/${alerta}/resolucion`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.recepcion, `/api/v1/dentistas/notas/${alerta}/resolucion`, {});
  assert.equal(r.body.code, 'ALERTA_RESUELTA');
  r = await http.post(S.recepcion, `/api/v1/dentistas/notas/${nota}/resolucion`, {});
  assert.equal(r.body.code, 'NO_ES_ALERTA');
  lista = (await http.get(S.lectura, `/api/v1/dentistas/notas?entidad=dentista&entidad_id=${doc}&estado=abiertas`)).body;
  assert.ok(!lista.items.some(n => n.id === alerta));
  const resuelta = (await owner.query('SELECT resolved_by FROM crm_notes WHERE laboratory_id=$1 AND id=$2', [lab, alerta])).rows[0];
  assert.equal(resuelta.resolved_by, S.recepcion.user);
  await assert.rejects(owner.query("UPDATE crm_notes SET body='editada' WHERE laboratory_id=$1 AND id=$2", [lab, nota]), /append-only/);
  await assert.rejects(owner.query('DELETE FROM crm_notes WHERE laboratory_id=$1 AND id=$2', [lab, nota]), /append-only/);
  const busq = (await http.get(S.recepcion, '/api/v1/dentistas/notas?q=MANANA')).body;
  assert.ok(busq.items.some(n => n.id === nota), 'búsqueda insensible a mayúsculas y acentos');
});

test('archivos de clientes y dentistas: subida, listado, descarga reautorizada y retiro', async () => {
  const id = await crearClinica();
  const pdf = Buffer.from('%PDF-1.4\n% contrato sintético de prueba\n%%EOF\n');
  const subir = (who, query, key = randomUUID()) => http.raw(who, {method: 'POST', url: `/api/v1/archivos?${new URLSearchParams(query)}`, payload: pdf,
    headers: {'content-type': 'application/octet-stream', 'idempotency-key': key}});
  const meta = {entidad: 'cliente', id, nombre: 'contrato-prueba.pdf', visibilidad: 'interna', categoria: 'contrato'};
  assert.equal((await subir(S.lectura, meta)).status, 403, 'subir exige dentistas.gestionar');
  assert.equal((await subir(S.recepcion, {...meta, visibilidad: 'comercial'})).status, 403, 'visibilidad comercial exige economía');
  const up = await subir(S.recepcion, meta);
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const fileId = up.body.attachment_id;
  const lista = (await http.get(S.recepcion, `/api/v1/dentistas/archivos?entidad=cliente&entidad_id=${id}`)).body;
  assert.deepEqual(lista.items.map(a => [a.id, a.categoria_label, a.entidad_nombre !== null]), [[fileId, 'Contrato', true]]);
  // Sin permiso sobre la entidad dueña, 404 como si no existiera: un 403 revelaría que el archivo existe (ERP-DISENO §3).
  assert.equal((await http.raw(S.tecnico, {url: `/api/v1/archivos/${fileId}/contenido`})).status, 404);
  const down = await http.raw(S.lectura, {url: `/api/v1/archivos/${fileId}/contenido`});
  assert.equal(down.status, 200);
  assert.match(String(down.body), /%PDF-1\.4/);
  assert.equal((await http.post(S.lectura, `/api/v1/archivos/${fileId}/retiro`, {reason: 'Sin permiso'})).status, 403);
  const ret = await http.post(S.recepcion, `/api/v1/archivos/${fileId}/retiro`, {reason: 'Documento sustituido (prueba)'});
  assert.equal(ret.status, 200, JSON.stringify(ret.body));
  assert.equal((await http.get(S.recepcion, `/api/v1/dentistas/archivos?entidad=cliente&entidad_id=${id}`)).body.items.length, 0);
  const conRetirados = (await http.get(S.recepcion, `/api/v1/dentistas/archivos?entidad=cliente&entidad_id=${id}&incluir_retirados=1`)).body.items;
  assert.equal(conRetirados[0].motivo_retiro, 'Documento sustituido (prueba)');
  const aud = (await owner.query("SELECT action FROM audit_entries WHERE laboratory_id=$1 AND module='dentistas' AND entity='cliente' AND entity_id=$2 ORDER BY occurred_at", [lab, id])).rows;
  assert.deepEqual(aud.map(a => a.action), ['cliente_creado', 'archivo_subido', 'archivo_retirado']);
});

test('archivos: escaneos de hasta 70 MiB (decisión de David, 2026-10-22; antes 60 MiB); uno más grande se rechaza', async () => {
  const id = await crearClinica();
  const stl = bytes => {
    const content = Buffer.alloc(bytes, 0x20);
    content.write('solid escaneo sintetico\n');
    return content;
  };
  const subir = (payload, nombre) => http.raw(S.recepcion, {method: 'POST',
    url: `/api/v1/archivos?${new URLSearchParams({entidad: 'cliente', id, nombre, visibilidad: 'interna'})}`, payload,
    headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  const politica = (await http.get(S.admin, '/api/v1/configuracion/ajustes/archivos.politica')).body;
  assert.deepEqual([politica.payload.limites_mib.stl, politica.payload.limites_mib.ply, politica.payload.limites_mib.dcm], [70, 70, 70]);
  const sobreTopeAnterior = await subir(stl(31 * 1048576), 'escaneo-31-mib.stl');
  assert.equal(sobreTopeAnterior.status, 201, `31 MiB se rechazaba con el tope anterior de 30 MiB: ${JSON.stringify(sobreTopeAnterior.body)}`);
  const justo = await subir(stl(70 * 1048576), 'escaneo-70-mib.stl');
  assert.equal(justo.status, 201, JSON.stringify(justo.body));
  // El parser corta el cuerpo antes de leer la política; el contrato sigue indicando el límite y la extensión.
  const grande = await subir(stl(70 * 1048576 + 1), 'escaneo-70-mib-mas-uno.stl');
  assert.deepEqual([grande.status, grande.body.code], [413, 'ARCHIVO_DEMASIADO_GRANDE']);
  assert.match(grande.body.message, /70 MiB.*\.stl/);
  // DICOM también comparte el tope técnico, aunque el parser lo rechace antes de examinar la firma.
  const dicom = Buffer.alloc(71 * 1048576, 0x20);
  dicom.write('DICM', 128, 'ascii');
  const grandeDicom = await subir(dicom, 'escaneo-71-mib.dcm');
  assert.deepEqual([grandeDicom.status, grandeDicom.body.code], [413, 'ARCHIVO_DEMASIADO_GRANDE']);
  assert.match(grandeDicom.body.message, /70 MiB.*\.dcm/);
});

test('archivos (049, REQ-23): el rechazo por tamaño viene de la política por tipo y respeta el límite menor que fije el laboratorio', async () => {
  const id = await crearClinica();
  const MiB = 1048576;
  const conCabecera = cabecera => bytes => {
    const content = Buffer.alloc(bytes, 0x20);
    content.write(cabecera);
    return content;
  };
  const pdf = conCabecera('%PDF-1.4\n'), stl = conCabecera('solid escaneo sintetico\n');
  const subir = (payload, nombre) => http.raw(S.recepcion, {method: 'POST',
    url: `/api/v1/archivos?${new URLSearchParams({entidad: 'cliente', id, nombre, visibilidad: 'interna'})}`, payload,
    headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  const ruta = '/api/v1/configuracion/ajustes/archivos.politica';
  const cur = (await http.get(S.admin, ruta)).body;
  // Límite por tipo: el PDF tiene 10 MiB en la semilla. 10 MiB + 1 cabe en el tope técnico (70 MiB): lo rechaza la política.
  assert.equal(cur.payload.limites_mib.pdf, 10);
  let r = await subir(pdf(10 * MiB), 'informe-10-mib.pdf');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await subir(pdf(10 * MiB + 1), 'informe-10-mib-mas-uno.pdf');
  assert.deepEqual([r.status, r.body.code], [413, 'ARCHIVO_DEMASIADO_GRANDE'], JSON.stringify(r.body));
  assert.match(r.body.message, /10 MiB para \.pdf/);
  // CA-145: Configuración baja STL a 40 MiB; el archivo de 45 MiB debe rechazarlo esa política.
  const w = await http.post(S.admin, ruta, {expected_revision: cur.revision, payload: {...cur.payload, limites_mib: {...cur.payload.limites_mib, stl: 40}},
    reason: 'Prueba REQ-23: límite menor de STL (sintético)'});
  assert.equal(w.status, 200, JSON.stringify(w.body));
  try {
    r = await subir(stl(40 * MiB), 'escaneo-40-mib.stl');
    assert.equal(r.status, 201, JSON.stringify(r.body));
    r = await subir(stl(40 * MiB + 1), 'escaneo-40-mib-mas-uno.stl');
    assert.deepEqual([r.status, r.body.code], [413, 'ARCHIVO_DEMASIADO_GRANDE'], JSON.stringify(r.body));
    assert.match(r.body.message, /40 MiB para \.stl/);
    r = await subir(stl(45 * MiB), 'escaneo-45-mib.stl');
    assert.deepEqual([r.status, r.body.code], [413, 'ARCHIVO_DEMASIADO_GRANDE'], JSON.stringify(r.body));
    assert.match(r.body.message, /40 MiB para \.stl/);
  } finally {
    const ahora = (await http.get(S.admin, ruta)).body;
    const x = await http.post(S.admin, ruta, {expected_revision: ahora.revision, payload: cur.payload, reason: 'Restaurar la política de archivos (prueba REQ-23)'});
    assert.equal(x.status, 200, JSON.stringify(x.body));
  }
  // Un tipo conocido sin límite configurado pide configuración; una extensión desconocida sigue siendo 415.
  const sinPdf = await http.get(S.admin, ruta);
  const limites = {...sinPdf.body.payload.limites_mib};
  delete limites.pdf;
  const sinLimite = await http.post(S.admin, ruta, {expected_revision: sinPdf.body.revision,
    payload: {...sinPdf.body.payload, limites_mib: limites}, reason: 'Prueba CA-145: tipo conocido sin límite'});
  assert.equal(sinLimite.status, 200, JSON.stringify(sinLimite.body));
  try {
    r = await subir(Buffer.from('%PDF-1.4\n'), 'sin-limite.pdf');
    assert.deepEqual([r.status, r.body.code], [409, 'CONFIGURACION_PENDIENTE'], JSON.stringify(r.body));
    assert.match(r.body.message, /\.pdf/);
    r = await subir(Buffer.from('archivo'), 'desconocido.xyz');
    assert.deepEqual([r.status, r.body.code], [415, 'TIPO_NO_ADMITIDO'], JSON.stringify(r.body));
  } finally {
    const ahora = (await http.get(S.admin, ruta)).body;
    const x = await http.post(S.admin, ruta, {expected_revision: ahora.revision, payload: cur.payload,
      reason: 'Restaurar la política de archivos (prueba CA-145)'});
    assert.equal(x.status, 200, JSON.stringify(x.body));
  }
});

test('archivos: solo la subida admite cuerpos binarios grandes; en otra ruta, 1 MiB se rechaza con 413 y sin sesión con 401, sin procesarse', async () => {
  // El lector application/octet-stream de la subida no debe ampliar el límite del cuerpo del resto de la API (256 KiB).
  const cuerpo = Buffer.alloc(1048576, 0x20);
  const r = await app.inject({method: 'POST', url: '/api/v1/inventario/consumos', payload: cuerpo,
    headers: {'content-type': 'application/octet-stream', cookie: `innovatech_session=${S.admin.token}`, origin: config.origin,
      'x-csrf-token': S.admin.csrf}});
  assert.equal(r.statusCode, 413, r.body);
  assert.equal(JSON.parse(r.body).code, 'SOLICITUD_DEMASIADO_GRANDE');
  // Sin sesión, la ruta la rechaza antes de leer el cuerpo (exigir sesión en el filtro de rutas, David, 2026-11-28).
  const sin = await app.inject({method: 'POST', url: '/api/v1/inventario/consumos', payload: cuerpo,
    headers: {'content-type': 'application/octet-stream'}});
  assert.equal(sin.statusCode, 401, sin.body);
  assert.equal(JSON.parse(sin.body).code, 'SESION_REQUERIDA');
});

test('historial y estadísticas derivados de órdenes reales; cursores ligados a sus filtros', async () => {
  const cl1 = await clientePorCodigo('CLN-001');
  const antes = (await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cl1}`)).body.ordenes.activas;
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001'});
  const h = (await http.get(S.recepcion, `/api/v1/dentistas/historial?cliente=${cl1}&limit=100`)).body;
  const sqlN = (await owner.query('SELECT count(*)::int AS n FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL', [lab, cl1])).rows[0].n;
  assert.equal(h.filtrados, sqlN);
  // En una suite compartida puede haber otras órdenes con ingreso posterior; buscar la propia por folio único.
  const folio = (await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].folio;
  const propia = (await http.get(S.recepcion, `/api/v1/dentistas/historial?cliente=${cl1}&q=${encodeURIComponent(folio)}&limit=100`)).body.items.find(i => i.order_id === orderId);
  assert.ok(propia, 'la orden capturada aparece en el historial filtrado por su folio');
  assert.equal(propia.estado_general, 'en-revision');
  assert.ok(h.items.length > 0 && h.items.every(i => i.cliente_id === cl1 && !('patient_reference' in i) && !('paciente' in i)));
  assert.equal((await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cl1}`)).body.ordenes.activas, antes + 1);
  const entregadas = (await http.get(S.recepcion, '/api/v1/dentistas/historial?estado=entregada&limit=100')).body;
  assert.ok(entregadas.items.length && entregadas.items.every(i => i.estado_general === 'entregada'));
  const p1 = (await http.get(S.recepcion, '/api/v1/dentistas/historial?limit=5')).body;
  assert.ok(p1.next_cursor);
  const p2 = (await http.get(S.recepcion, `/api/v1/dentistas/historial?limit=5&cursor=${p1.next_cursor}`)).body;
  assert.equal(p2.items.length, 5);
  assert.ok(p2.items.every(i => !p1.items.some(j => j.order_id === i.order_id)));
  const mal = await http.get(S.recepcion, `/api/v1/dentistas/historial?limit=5&estado=entregada&cursor=${p1.next_cursor}`);
  assert.equal(mal.status, 400);
  assert.equal(mal.body.code, 'CURSOR_INCOMPATIBLE');

  const est = (await http.get(S.recepcion, '/api/v1/dentistas/estadisticas?periodo=todo')).body;
  const tot = (await owner.query('SELECT count(*)::int AS n,count(*) FILTER (WHERE oa.delivered_at IS NOT NULL)::int AS e FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL', [lab])).rows[0];
  assert.equal(est.ordenes.total, tot.n);
  assert.equal(est.entrega.entregadas, tot.e);
  assert.equal(est.economia.visible, false);
  assert.ok(est.top_doctores.length > 0 && est.top_doctores.every(t => !('facturado' in t)));
  const estCon = (await http.get(S.lectura, `/api/v1/dentistas/estadisticas?periodo=todo&cliente=${cl1}`)).body;
  assert.equal(estCon.economia.visible, true);
  assert.deepEqual(estCon.top_clientes, [], 'con filtro de cliente no hay ranking de clientes');
  assert.equal((await http.get(S.recepcion, '/api/v1/dentistas/estadisticas?periodo=siglo')).status, 400);
});

test('resumen y directorios: conteos coherentes con la base y búsqueda sin acentos', async () => {
  const r = (await http.get(S.recepcion, '/api/v1/dentistas/resumen')).body;
  const n = (await owner.query(`SELECT (SELECT count(*) FROM customers WHERE laboratory_id=$1 AND kind='clinic')::int AS clinicas,
    (SELECT count(*) FROM dentists WHERE laboratory_id=$1)::int AS doctores,(SELECT count(*) FROM crm_notes WHERE laboratory_id=$1)::int AS notas`, [lab])).rows[0];
  assert.deepEqual([r.conteos.clinicas, r.conteos.doctores, r.conteos.notas], [n.clinicas, n.doctores, n.notas]);
  const sus = (await http.get(S.recepcion, '/api/v1/dentistas/clientes?estado=suspendido')).body;
  assert.ok(sus.items.length && sus.items.every(i => i.estado === 'suspendido'));
  const acc = (await http.get(S.recepcion, '/api/v1/dentistas/clientes?q=clinica%20villanueva')).body;
  assert.ok(acc.items.some(i => i.nombre === 'Clínica Villanueva & Ríos'));
  const imp = (await http.get(S.recepcion, '/api/v1/dentistas/doctores?especialidad=implantologia')).body;
  assert.ok(imp.items.length && imp.items.every(i => i.especialidad === 'implantologia'));
  const ind = (await http.get(S.recepcion, '/api/v1/dentistas/doctores?cliente=independientes')).body;
  assert.ok(ind.items.length && ind.items.every(i => i.vinculos.some(v => v.tipo === 'independent_dentist' && v.activo)));
  const pag = (await http.get(S.recepcion, '/api/v1/dentistas/doctores?limit=2')).body;
  assert.equal(pag.items.length, 2);
  const pag2 = (await http.get(S.recepcion, `/api/v1/dentistas/doctores?limit=2&cursor=${pag.next_cursor}`)).body;
  assert.ok(pag2.items.length > 0 && pag2.items.every(i => !pag.items.some(j => j.id === i.id)));
});

test('R-30/CA-018: dar de alta un doctor con dos clínicas activas se rechaza con 409 y no deja ni el doctor ni sus vínculos', async () => {
  const [a, b] = [await crearClinica(), await crearClinica()];
  const nombre = `Dr. Dos clínicas ${sufijo()} · SINTÉTICO`;
  const r = await http.post(S.recepcion, '/api/v1/dentistas/doctores', {nombre, clinicas: [a, b]});
  assert.deepEqual([r.status, r.body.code], [409, 'DENTISTA_CON_CLIENTE_ACTIVO'], JSON.stringify(r.body));
  assert.equal((await owner.query('SELECT 1 FROM dentists WHERE laboratory_id=$1 AND display_name=$2', [lab, nombre])).rowCount, 0, 'la operación no deja nada');
});

// R-252 retirada (David, 2026-11-27; migración 232): el técnico con laboratorio propio es un dentista más. La cuenta propia ya
// no tiene marca de técnico: ni columna, ni campo en la respuesta, y el servidor rechaza el campo si alguien lo envía.
test('cuenta propia: ya no existe la marca de técnico (el técnico es un dentista más)', async () => {
  const nombre = `Dr. Propio ${sufijo()} · SINTÉTICO`;
  const rechazada = await http.post(S.recepcion, '/api/v1/dentistas/doctores', {nombre: `${nombre} X`, clinicas: [], cuenta_independiente: {nombre, estado: 'activo', tecnico: true}});
  assert.equal(rechazada.status, 400, JSON.stringify(rechazada.body));
  const r = await http.post(S.recepcion, '/api/v1/dentistas/doctores', {nombre, clinicas: [], cuenta_independiente: {nombre, estado: 'activo'}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await owner.query("SELECT 1 FROM information_schema.columns WHERE table_name='customer_profiles' AND column_name='is_technician'")).rowCount, 0, 'la columna no existe');
  assert.deepEqual((await owner.query('SELECT cu.kind,cu.display_name FROM customers cu WHERE cu.laboratory_id=$1 AND cu.id=$2', [lab, r.body.customer_id])).rows[0], {kind: 'independent_dentist', display_name: nombre});
  const ficha = (await http.get(S.recepcion, `/api/v1/dentistas/doctores/${r.body.dentist_id}`)).body;
  assert.equal(ficha.nombre, nombre, 'la ficha de doctor lleva el mismo nombre');
  assert.equal('tecnico' in (ficha.cuenta_independiente ?? {}), false);
});
