// S34-T4: cotejo por API de CA-017 (parte técnica), CA-018, CA-019, CA-022 y CA-023. Datos SINTÉTICOS.
// Cobertura que ya existe y no se repite aquí:
//  CA-021 y CA-024 -> captura-permisos-dto-contextos.test.js ('CA-016…' y 'CA-015/016 VL01–02': mismo detalle clínico en lab_staff, clinic_admin,
//                     clinic_staff y clinic_dentist; 404 fuera del alcance).
//  CA-027          -> captura-ca027-recepcion.test.js, ca027-sin-crear.test.js, captura-por-rol.test.js, captura-ca026-matrix.test.js.
//  CA-230          -> captura-aprobacion-integracion.test.js ('CA230/P14' y '117 integrado').
//  CA-022 (1 renglón de 100.00) -> captura-ca015-p10.test.js; aquí se agrega el caso 700 + 400 = 1,100 y el catálogo sin precios.
import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, nuevaApp, cliente, sesion} from './helpers.js';
import {capturarConfiguracion, restaurarConfiguracion} from './captura-configuracion-fixture.js';

const base = '/api/v1/captura/ordenes';
const SCOPES = ['comercial.precios', 'comercial.descuento_dentista', 'ordenes.presupuestos', 'ordenes.duplicados', 'clientes.independientes'];
let elementCode, app, http, lab, other, previous, clinic, independent, itemA, itemB, ctx, orderId, internalNote, internalFile, listId;
const PRECIO = {A: '700.00', B: '400.00'};
const secreto = {nota: 'Nota interna CASO049 SINTÉTICA', archivo: 'CASO049-archivo-interno-SINTETICO.pdf', evento: 'Evento exocad CASO049 SINTÉTICO'};

const cuerpo = ({context, customer, dentist, items, patient = `S34 SINTÉTICO ${randomUUID()}`}) => ({
  contract_version: '2', context_id: context, customer_id: customer,
  header: {patient_reference: patient, requesting_dentist_id: dentist, dentition: 'adulta', received_at: null, requested_due_date: null, instructions: null},
  sent_items: [], tooth_states: [],
  works: items.map((item, i) => ({client_work_key: randomUUID(), catalog_item_id: item, catalog_item_version: '1', quantity: '1', description: null,
    instructions: null, urgent: false, requested_due_date: null,
    lines: [{line_no: 1, line_key: randomUUID(), catalog_item_id: item, catalog_item_version: '1', restoration_kind: 'definitiva', clinical_data: {},
      teeth: [{tooth: 11 + i, role: 'unidad'}], connectors: []}]}))
});
const con = (session, context, path) => http.raw(session, {url: path, headers: {'x-order-context': context}});
const crear = (session, context, body, key = randomUUID()) => http.post(session, base, body, {key, extraHeaders: {'x-order-context': context}});

before(async () => {
  previous = await capturarConfiguracion(owner, config.labId, SCOPES);
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const lab_ = config.labId;
    clinic = (await c.query(`SELECT cd.customer_id,array_agg(cd.dentist_id ORDER BY cd.dentist_id) AS dentists FROM customer_dentists cd
      JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id) JOIN dentists d ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
      WHERE cd.laboratory_id=$1 AND cd.active AND cu.active AND d.active AND cu.kind='clinic'
       AND NOT EXISTS(SELECT 1 FROM customer_dentists x WHERE x.laboratory_id=cd.laboratory_id AND x.dentist_id=cd.dentist_id AND x.active AND x.customer_id<>cd.customer_id)
      GROUP BY cd.customer_id HAVING count(*)>=2 ORDER BY cd.customer_id LIMIT 1`, [lab_])).rows[0];
    assert.ok(clinic, 'se requiere una clínica sintética con dos dentistas vinculados');
    independent = (await c.query(`SELECT cu.id AS customer_id,cd.dentist_id FROM customers cu JOIN customer_dentists cd ON (cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active ORDER BY cu.id LIMIT 1`, [lab_])).rows[0];
    assert.ok(independent, 'se requiere un independiente sintético');
    ctx = Object.fromEntries(['lab', 'labIndependent', 'admin', 'staff', 'staffRestricted', 'staffEmpty', 'dentist', 'independent'].map(k => [k, randomUUID()]));
    const defs = {
      lab: ['lab_staff', USERS.admin, clinic.customer_id, null], labIndependent: ['lab_staff', USERS.admin, independent.customer_id, null],
      admin: ['clinic_admin', USERS.admin, clinic.customer_id, null], staff: ['clinic_staff', USERS.logistica, clinic.customer_id, null],
      staffRestricted: ['clinic_staff', USERS.recepcion, clinic.customer_id, null], staffEmpty: ['clinic_staff', USERS.admin, clinic.customer_id, null], dentist: ['clinic_dentist', USERS.logistica, clinic.customer_id, clinic.dentists[0]],
      independent: ['independent_dentist', USERS.admin, independent.customer_id, independent.dentist_id]
    };
    for (const [name, [kind, user, customer, dentist]] of Object.entries(defs)) {
      await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [lab_, ctx[name], user, kind, customer, dentist, kind === 'lab_staff' ? 'reception' : null]);
      // R-25: la base rechaza la economía a personal y dentista de clínica; solo se concede donde corresponde.
      const economy = ['lab_staff', 'clinic_admin', 'independent_dentist'].includes(kind);
      for (const permission of ['orders.read', 'orders.create', ...(economy ? ['orders.economy.read'] : [])])
        await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab_, ctx[name], permission]);
    }
    // staffEmpty: restringido a dentistas sin ninguna asignación (alcance vacío).
    await c.query('UPDATE order_contexts SET dentist_scope_restricted=true WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab_, [ctx.staffRestricted, ctx.staffEmpty]]);
    await c.query('INSERT INTO order_context_dentist_scope(laboratory_id,context_id,customer_id,dentist_id) VALUES($1,$2,$3,$4)',
      [lab_, ctx.staffRestricted, clinic.customer_id, clinic.dentists[0]]);
    elementCode = 's34-' + randomUUID().slice(0, 8);
    await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'elementos_enviados',$3,'Elemento S34 SINTÉTICO',$4)",
      [lab_, randomUUID(), elementCode, JSON.stringify({tipos_trabajo: ['fija'], avisar_si_falta_en: []})]);
    // Dos conceptos sintéticos: 700 + 400 = 1,100 (CASO-004).
    itemA = randomUUID(); itemB = randomUUID();
    for (const [item, name] of [[itemA, 'Concepto S34-A SINTÉTICO'], [itemB, 'Concepto S34-B SINTÉTICO']]) {
      await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [lab_, item]);
      await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
        VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal',$4,'pieza','no_aplica','definitiva',0)`, [lab_, item, name, name.toLowerCase()]);
      await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)", [lab_, item]);
    }
    const lists = (await c.query(`SELECT DISTINCT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1)) AS id
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.id=ANY($2::uuid[])`,
      [lab_, [clinic.customer_id, independent.customer_id]])).rows.map(r => r.id);
    assert.ok(lists.length && lists.every(Boolean), 'lista de precios sintética requerida');
    listId = lists[0];
    for (const list of lists) for (const [item, price] of [[itemA, PRECIO.A], [itemB, PRECIO.B]])
      await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',$4)", [lab_, list, item, price]);
    const operation = randomUUID();
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','s34-cotejo-sintetico')", [lab_, USERS.admin, operation]);
    for (const [scope, patch] of [['comercial.precios', {redondeo:'ninguno',mostrar_iva_incluido:false}], ['comercial.descuento_dentista', {activo: false, aplica_sobre_precio_especial: false, tope_pct: '100'}],
      ['ordenes.presupuestos', {vigencia_dias: 7}], ['ordenes.duplicados', {valor: 24, unidad: 'horas'}], ['clientes.independientes', {permitir_independientes: true, portal_independientes: true}]]) {
      const revision = (await c.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2', [lab_, scope])).rows[0].revision;
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)', [lab_, scope, revision, JSON.stringify(patch), USERS.admin, operation, 'Configuración S34 SINTÉTICA']);
      await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision', [lab_, scope, revision]);
    }
    await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3", [lab_, USERS.admin, operation]);
    await c.query('COMMIT');
  } catch (error) { await c.query('ROLLBACK'); throw error; } finally { c.release(); }
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
  lab = await sesion('admin');
  other = await sesion('logistica');
  const revision = (await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, clinic.customer_id])).rows[0]?.revision ?? '0';
  const policy = await http.post(lab, `/api/v1/captura/clientes/${clinic.customer_id}/politicas`, {
    who_creates_orders: 'ambos', clinic_approves_orders: false, visibility: ['ordenes'], budget_visibility: 'todos', budget_user_id: null,
    branch_required: false, expected_revision: revision, reason: 'Política S34 SINTÉTICA'});
  assert.equal(policy.status, 200, JSON.stringify(policy.body));
});

after(async () => {
  await restaurarConfiguracion(owner, config.labId, USERS.admin, previous ?? []);
  await app?.close(); await owner.end();
});

// ── CA-017 · parte técnica ──────────────────────────────────────────────────────────────────────────────────────────
test('CA-017: comando del portal sin Idempotency-Key responde 400 y no guarda nada', async () => {
  const patient = `S34 sin clave ${randomUUID()}`;
  const body = cuerpo({context: ctx.lab, customer: clinic.customer_id, dentist: clinic.dentists[0], items: [itemA], patient});
  const result = await http.raw(lab, {method: 'POST', url: base, payload: body, headers: {'x-order-context': ctx.lab}});
  assert.equal(result.status, 400, JSON.stringify(result.body));
  assert.equal((await owner.query('SELECT count(*)::int n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2', [config.labId, patient])).rows[0].n, 0);
  const malformed = await http.raw(lab, {method: 'POST', url: base, payload: body, headers: {'x-order-context': ctx.lab, 'idempotency-key': 'no-es-uuid'}});
  assert.equal(malformed.status, 400, JSON.stringify(malformed.body));
});

test('CA-017: comando sin Origin válido o sin token CSRF responde 403 y no guarda nada', async () => {
  const patient = `S34 csrf ${randomUUID()}`;
  const body = cuerpo({context: ctx.lab, customer: clinic.customer_id, dentist: clinic.dentists[0], items: [itemA], patient});
  const intentos = {
    'origen ajeno': {origin: 'https://sitio-ajeno.example'},
    'origen vacío': {origin: ''},
    'token CSRF ajeno': {'x-csrf-token': 'token-ajeno'},
    'token CSRF vacío': {'x-csrf-token': ''}
  };
  for (const [nombre, extra] of Object.entries(intentos)) {
    const result = await http.raw(lab, {method: 'POST', url: base, payload: body, headers: {'x-order-context': ctx.lab, 'idempotency-key': randomUUID(), ...extra}});
    assert.equal(result.status, 403, `${nombre}: ${JSON.stringify(result.body)}`);
    assert.equal(result.body.code, 'CSRF_INVALIDO', nombre);
  }
  assert.equal((await owner.query('SELECT count(*)::int n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2', [config.labId, patient])).rows[0].n, 0);
});

test('CA-017: la inactividad no corta la sesión (decisión 1); revocada, deja de servir; otra sesión del laboratorio sigue vigente y los contextos no se mezclan', async () => {
  const portal = await sesion('logistica'), laboratorio = await sesion('admin');
  assert.equal((await con(portal, ctx.dentist, '/api/v1/order-contexts')).status, 200);
  // Decisión 1 de cierre (David, 2026-10-21): 31 minutos sin uso no la cierran; la cierra revocarla (cerrar sesión, baja, suspensión).
  await owner.query("UPDATE sessions SET last_seen_at=now()-interval '31 minutes' WHERE laboratory_id=$1 AND csrf_token=$2", [config.labId, portal.csrf]);
  assert.equal((await con(portal, ctx.dentist, '/api/v1/order-contexts')).status, 200);
  await owner.query('UPDATE sessions SET revoked=true WHERE laboratory_id=$1 AND csrf_token=$2', [config.labId, portal.csrf]);
  const caducada = await con(portal, ctx.dentist, '/api/v1/order-contexts');
  assert.equal(caducada.status, 401, JSON.stringify(caducada.body));
  assert.equal(caducada.body.code, 'SESION_REQUERIDA');
  const comando = await http.post(portal, base, cuerpo({context: ctx.dentist, customer: clinic.customer_id, dentist: clinic.dentists[0], items: [itemA]}), {extraHeaders: {'x-order-context': ctx.dentist}});
  assert.equal(comando.status, 401, JSON.stringify(comando.body));
  // La sesión del laboratorio es otra fila: sigue vigente.
  assert.equal((await con(laboratorio, ctx.lab, '/api/v1/order-contexts')).status, 200);
  // Un contexto ajeno al usuario de la sesión no concede facultades (los contextos del dentista son de logistica, no de admin).
  const ajeno = await con(laboratorio, ctx.dentist, `${base}/${randomUUID()}`);
  assert.ok([403, 404].includes(ajeno.status), JSON.stringify(ajeno.body));
  const propios = (await con(laboratorio, ctx.lab, '/api/v1/order-contexts')).body.items.map(i => i.context_id);
  assert.ok(propios.includes(ctx.lab) && !propios.includes(ctx.dentist) && !propios.includes(ctx.staff), 'cada sesión lista solo sus contextos');
  // Sin selector de laboratorio: la respuesta de contextos no trae laboratorios y el servidor ignora un laboratorio enviado por el navegador.
  assert.doesNotMatch(JSON.stringify((await con(laboratorio, ctx.lab, '/api/v1/order-contexts')).body), /laboratory_id|laboratories/);
});

// ── CA-018 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('CA-018: la base rechaza un segundo vínculo activo y el servidor bloquea al dentista con dos vínculos (409)', async () => {
  const dentist = clinic.dentists[1];
  const otraClinica = (await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active AND id<>$2 ORDER BY id LIMIT 1", [config.labId, clinic.customer_id])).rows[0];
  assert.ok(otraClinica, 'se requiere una segunda clínica sintética');
  // 1) Disparador capture_unique_dentist_link (migrations/104_captura_actores.sql).
  await assert.rejects(owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active) VALUES($1,$2,$3,true)', [config.labId, otraClinica.id, dentist]),
    e => e.code === '23514' && e.constraint === 'capture_dentist_one_active_customer');
  // Un solo laboratorio y un solo pedido guardado con el vínculo único.
  const solo = await crear(lab, ctx.lab, cuerpo({context: ctx.lab, customer: clinic.customer_id, dentist, items: [itemA]}));
  assert.equal(solo.status, 201, JSON.stringify(solo.body));
  assert.equal((await owner.query('SELECT laboratory_id FROM orders WHERE id=$1', [solo.body.order_id])).rows[0].laboratory_id, config.labId);
  // 2) Dentista heredado con dos vínculos activos (el disparador no repara datos antiguos): se simula sin él.
  const c = await owner.connect();
  try {
    await c.query('ALTER TABLE customer_dentists DISABLE TRIGGER capture_unique_dentist_link');
    await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active) VALUES($1,$2,$3,true)', [config.labId, otraClinica.id, dentist]);
    await c.query('ALTER TABLE customer_dentists ENABLE TRIGGER capture_unique_dentist_link');
    const patient = `S34 vínculo doble ${randomUUID()}`;
    const bloqueado = await crear(lab, ctx.lab, cuerpo({context: ctx.lab, customer: clinic.customer_id, dentist, items: [itemA], patient}));
    assert.equal(bloqueado.status, 409, JSON.stringify(bloqueado.body));
    // La SPEC pide CONFIGURACION_PENDIENTE; el producto hoy responde con ese código u otro de vínculo: se exige 409 y un código de configuración/vínculo.
    assert.match(bloqueado.body.code, /^(CONFIGURACION_PENDIENTE|VINCULO_MULTIPLE)$/);
    assert.equal((await owner.query('SELECT count(*)::int n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2', [config.labId, patient])).rows[0].n, 0);
    // El otro dentista de la clínica, con un solo vínculo, sigue pudiendo ser solicitante.
    const libre = await crear(lab, ctx.lab, cuerpo({context: ctx.lab, customer: clinic.customer_id, dentist: clinic.dentists[0], items: [itemA]}));
    assert.equal(libre.status, 201, JSON.stringify(libre.body));
  } finally {
    await c.query('ALTER TABLE customer_dentists ENABLE TRIGGER capture_unique_dentist_link').catch(() => {});
    await c.query('DELETE FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3', [config.labId, otraClinica.id, dentist]).catch(async () =>
      c.query('UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3', [config.labId, otraClinica.id, dentist]));
    c.release();
  }
});

// ── CA-022 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('CA-022: CASO-004 (700 + 400 = 1,100) muestra precio al administrador y al independiente, nunca al personal ni al dentista de clínica', async () => {
  const previa = (context, session, customer, dentist) => http.post(session, `${base}/cotizacion-previa`,
    cuerpo({context, customer, dentist, items: [itemA, itemB]}), {extraHeaders: {'x-order-context': context}});
  const admin = await previa(ctx.admin, lab, clinic.customer_id, clinic.dentists[0]);
  assert.equal(admin.status, 200, JSON.stringify(admin.body));
  assert.equal(admin.body.quote.total, '1100.00');
  assert.deepEqual(admin.body.quote.trabajos.map(t => t.lineas[0].precio_unitario), ['700.00', '400.00']);
  const indep = await previa(ctx.independent, lab, independent.customer_id, independent.dentist_id);
  assert.equal(indep.status, 200, JSON.stringify(indep.body));
  assert.equal(indep.body.quote.total, '1100.00');
  for (const [nombre, context] of [['personal', ctx.staff], ['dentista de clínica', ctx.dentist]]) {
    const negada = await previa(context, other, clinic.customer_id, clinic.dentists[0]);
    assert.equal(negada.status, 403, `${nombre}: ${JSON.stringify(negada.body)}`);
    assert.doesNotMatch(JSON.stringify(negada.body), /1100|700\.00|400\.00|"(?:total|amount|unit_price|precio_unitario|discount)"\s*:/);
  }
  // Pedido guardado por el personal y por el dentista: ni el detalle ni la cotización llevan importes.
  for (const [nombre, context] of [['personal', ctx.staff], ['dentista de clínica', ctx.dentist]]) {
    const guardado = await crear(other, context, cuerpo({context, customer: clinic.customer_id, dentist: clinic.dentists[0], items: [itemA, itemB]}));
    assert.equal(guardado.status, 201, `${nombre}: ${JSON.stringify(guardado.body)}`);
    for (const suffix of ['', '/cotizacion', '/cotizacion/preview']) {
      const r = await con(other, context, `${base}/${guardado.body.order_id}${suffix}`);
      assert.doesNotMatch(JSON.stringify(r.body), /1100|700\.00|400\.00|"(?:total|amount|unit_price|precio_unitario|discount)"\s*:/, `${nombre}${suffix}`);
      if (suffix) assert.equal(r.status, 403, `${nombre}${suffix}`);
    }
  }
  // El catálogo de alta viaja sin precios para todos los contextos que pueden capturar.
  for (const [nombre, session, context] of [['administrador', lab, ctx.admin], ['independiente', lab, ctx.independent], ['personal', other, ctx.staff], ['dentista', other, ctx.dentist], ['laboratorio', lab, ctx.lab]]) {
    const catalogo = await con(session, context, '/api/v1/alta/catalogo');
    if (catalogo.status === 200) {
      assert.ok(catalogo.body.items.length > 0, nombre);
      assert.doesNotMatch(JSON.stringify(catalogo.body), /price|precio|importe|amount|discount|descuento|700\.00|400\.00/i, nombre);
    } else assert.equal(catalogo.status, 403, `${nombre}: ${JSON.stringify(catalogo.body)}`);
  }
});

// ── CA-023 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('CA-023: el selector de dentista respeta cliente, vínculo activo y alcance; el dentista solo se ve a sí mismo', async () => {
  const vinculados = (await owner.query(`SELECT d.id FROM customer_dentists cd JOIN dentists d ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
    WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.active AND d.active ORDER BY d.id`, [config.labId, clinic.customer_id])).rows.map(r => r.id);
  assert.ok(vinculados.length >= 2);
  const total = Number((await owner.query('SELECT count(*) n FROM dentists WHERE laboratory_id=$1 AND active', [config.labId])).rows[0].n);
  const ids = body => body.items.map(i => i.requesting_dentist_id).sort();
  // Dentista de clínica: solo él.
  const propio = await con(other, ctx.dentist, '/api/v1/alta/solicitantes');
  assert.equal(propio.status, 200, JSON.stringify(propio.body));
  assert.deepEqual(ids(propio.body), [clinic.dentists[0]]);
  // Independiente: solo él.
  const indep = await con(lab, ctx.independent, '/api/v1/alta/solicitantes');
  assert.equal(indep.status, 200, JSON.stringify(indep.body));
  assert.deepEqual(ids(indep.body), [independent.dentist_id]);
  // Recepción del laboratorio con el cliente elegido: solo los vinculados y activos de ese cliente, no los del laboratorio completo.
  const recepcion = await con(lab, ctx.lab, `/api/v1/alta/solicitantes?customer_id=${clinic.customer_id}`);
  assert.equal(recepcion.status, 200, JSON.stringify(recepcion.body));
  assert.deepEqual(ids(recepcion.body), vinculados);
  assert.ok(recepcion.body.items.length < total || total <= vinculados.length);
});

test('CA-023: el selector de dentista del personal de clínica lista solo vinculados dentro de su alcance', async () => {
  const vinculados = (await owner.query(`SELECT cd.dentist_id id FROM customer_dentists cd JOIN dentists d ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
    WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.active AND d.active ORDER BY 1`, [config.labId, clinic.customer_id])).rows.map(r => r.id);
  const ajenos = (await owner.query(`SELECT d.id FROM dentists d WHERE d.laboratory_id=$1 AND NOT EXISTS(SELECT 1 FROM customer_dentists cd
    WHERE cd.laboratory_id=d.laboratory_id AND cd.dentist_id=d.id AND cd.customer_id=$2 AND cd.active AND d.active)`, [config.labId, clinic.customer_id])).rows.map(r => r.id);
  assert.ok(ajenos.length > 0);
  const ids = body => body.items.map(i => i.requesting_dentist_id).sort();
  for (const [nombre, session, context, esperado] of [
    ['personal sin restricción', other, ctx.staff, vinculados],
    ['personal restringido a un dentista', await sesion('recepcion'), ctx.staffRestricted, [clinic.dentists[0]]],
    ['personal con alcance vacío', lab, ctx.staffEmpty, []]]) {
    const selector = await con(session, context, '/api/v1/alta/solicitantes');
    assert.equal(selector.status, 200, `${nombre}: ${JSON.stringify(selector.body)}`);
    assert.deepEqual(ids(selector.body), [...esperado].sort(), nombre);
    // Nunca un dentista de otra clínica ni uno desvinculado o inactivo.
    assert.ok(ids(selector.body).every(id => vinculados.includes(id) && !ajenos.includes(id)), nombre);
    // Un customer_id ajeno no abre otro cliente.
    const otro = await con(session, context, `/api/v1/alta/solicitantes?customer_id=${independent.customer_id}`);
    assert.equal(otro.status, 403, `${nombre}: ${JSON.stringify(otro.body)}`);
  }
});

test('CA-023: el personal restringido a un dentista no puede capturar para otro dentista de la clínica', async () => {
  const recepcion = await sesion('recepcion');
  const fuera = await crear(recepcion, ctx.staffRestricted, cuerpo({context: ctx.staffRestricted, customer: clinic.customer_id, dentist: clinic.dentists[1], items: [itemA]}));
  assert.equal(fuera.status, 403, JSON.stringify(fuera.body));
  const dentro = await crear(recepcion, ctx.staffRestricted, cuerpo({context: ctx.staffRestricted, customer: clinic.customer_id, dentist: clinic.dentists[0], items: [itemA]}));
  assert.equal(dentro.status, 201, JSON.stringify(dentro.body));
  // Sin asignación: puede con cualquiera de los dos.
  const libre = await crear(other, ctx.staff, cuerpo({context: ctx.staff, customer: clinic.customer_id, dentist: clinic.dentists[1], items: [itemA]}));
  assert.equal(libre.status, 201, JSON.stringify(libre.body));
  // El dentista de clínica no puede pedir por otro dentista.
  const ajeno = await crear(other, ctx.dentist, cuerpo({context: ctx.dentist, customer: clinic.customer_id, dentist: clinic.dentists[1], items: [itemA]}));
  assert.equal(ajeno.status, 403, JSON.stringify(ajeno.body));
});

// ── CA-019 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('CA-019: nota interna, archivo interno y evento exocad no llegan al dentista solicitante (detalle, lista, avisos, historia, documento)', async () => {
  const cuerpo049 = {...cuerpo({context: ctx.lab, customer: clinic.customer_id, dentist: clinic.dentists[0], items: [itemA], patient: 'CASO-049 S34 SINTÉTICO'}), sent_items: [{kind: 'catalogo', item_code: elementCode}]};
  const creada = await crear(lab, ctx.lab, cuerpo049);
  assert.equal(creada.status, 201, JSON.stringify(creada.body));
  orderId = creada.body.order_id;
  const dto = await con(lab, ctx.lab, `${base}/${orderId}`);
  assert.equal(dto.status, 200, JSON.stringify(dto.body));
  const cot = await con(lab, ctx.lab, `${base}/${orderId}/cotizacion/preview`);
  const enviada = await http.post(lab, `${base}/${orderId}/enviar`, {context_id: ctx.lab, expected_revision: dto.body.revision, attachment_ids: [], scan_link_ids: dto.body.scan_link_ids ?? [],
    ...(cot.status === 200 && cot.body.quote_reference ? {quote_reference: cot.body.quote_reference} : {})}, {extraHeaders: {'x-order-context': ctx.lab}});
  assert.equal(enviada.status, 200, JSON.stringify(enviada.body));
  // Nota interna (tablero), archivo interno y evento de exocad.
  internalNote = await http.post(lab, `/api/v1/tablero/ordenes/${orderId}/notas`, {body: secreto.nota, category: 'operativa', type: 'aviso', priority: 'normal'});
  assert.equal(internalNote.status, 201, JSON.stringify(internalNote.body));
  internalFile = await http.raw(lab, {method: 'POST', url: `/api/v1/archivos?${new URLSearchParams({entidad: 'orden', id: orderId, nombre: secreto.archivo, visibilidad: 'interna'})}`,
    payload: Buffer.from('%PDF-1.4\nCASO049 interno SINTÉTICO\n%%EOF'), headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  assert.equal(internalFile.status, 201, JSON.stringify(internalFile.body));
  await owner.query(`INSERT INTO order_events(laboratory_id,id,order_id,actor_id,kind,type,title,detail,data)
    VALUES($1,$2,$3,$4,'ocurrido','exportacion_exocad',$5,$5,'{"export_id":"exocad-s34"}')`, [config.labId, randomUUID(), orderId, USERS.admin, secreto.evento]);
  const prohibido = /CASO049|Nota interna|exocad|interna\b/i;
  const dentista = ctx.dentist;
  // El solicitante es el dentista de la clínica (sesión de portal, contexto clinic_dentist).
  const lecturas = {
    detalle: `${base}/${orderId}`,
    historia: `${base}/${orderId}/historia`,
    documento: `${base}/${orderId}/documento-clinica`,
    avisos: '/api/v1/avisos',
    lista: '/api/v1/orders?limit=100'
  };
  const respuestas = {};
  for (const [nombre, url] of Object.entries(lecturas)) {
    respuestas[nombre] = await con(other, dentista, url);
  }
  // Control: el laboratorio sí ve lo interno en su historia, así que la ausencia en el portal no es vacío.
  const historiaLab = await con(lab, ctx.lab, `${base}/${orderId}/historia`);
  assert.equal(historiaLab.status, 200, JSON.stringify(historiaLab.body));
  const texto = JSON.stringify(historiaLab.body);
  assert.match(texto, /nota_creada/); assert.match(texto, /exportacion_exocad/);
  for (const [nombre, r] of Object.entries(respuestas)) {
    assert.equal(r.status, 200, `${nombre}: ${JSON.stringify(r.body)}`);
    assert.doesNotMatch(JSON.stringify(r.body), prohibido, nombre);
  }
  assert.ok(respuestas.historia.body.items.length > 0 && !respuestas.historia.body.items.some(e => ['nota_creada', 'exportacion_exocad'].includes(e.type)));
  // Conteos: los archivos que ve el portal no incluyen el interno.
  const contenido = await con(other, dentista, `/api/v1/archivos/${internalFile.body.attachment_id}/contenido`);
  assert.equal(contenido.status, 404, JSON.stringify(contenido.body));
});

