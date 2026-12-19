import pg from 'pg';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {cargarConfig, ownerDb, DEFAULT_WAREHOUSE_ID, LAB_ID} from '../src/config.js';
import {digest, secret} from '../src/security.js';
import {demandSnapshot} from '../src/inventory.js';
import {almacenPredeterminado} from '../src/almacen.js';
import {PAGOS_Y_COSTOS} from '../src/roles-propuestos.js';

// Pruebas del perfil erp sobre PostgreSQL real. Solo se ejecutan contra una base de PRUEBA ya migrada y sembrada
// (innovatech_erp_local_test_<caso>): nunca contra la base de trabajo innovatech_erp_local.
// Las pruebas corren sobre la semilla de desarrollo: su laboratorio tiene id fijo (la API lo comprueba contra la base).
export const config = Object.freeze({...cargarConfig(), labId: LAB_ID});
// LIS-30 (David, 2026-11-20): Órdenes, Tablero, Consumo UP y Diferencias sirven a quien no escribió una foto de hasta 30 s.
// Las pruebas que miden otra propiedad (cortes, versiones, proyección, refrescadores) leyendo como otra persona justo
// después de escribir usan listas sin atraso (1 ms); el atraso de 30 s y el autor se prueban en frescura-listas.test.js.
export const configListasSinAtraso = Object.freeze({...config, frescura: Object.freeze({...config.frescura, listasMs: 1})});
// Almacén principal (predeterminado) de la semilla de desarrollo.
export const ALMACEN_PRINCIPAL = DEFAULT_WAREHOUSE_ID;
// Bodega única (David, 2026-12-15): la API no crea almacenes, pero la base conserva warehouse_id. Las pruebas que necesitan una
// segunda posición (un lote sin existencia en la Bodega, una entrada concurrente en otro lado) usan un almacén heredado creado aquí.
export async function almacenHeredado(code = 'HEREDADO-PRUEBA') {
  await owner.query(`INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,gen_random_uuid(),$2,'Almacén heredado · SINTÉTICO')
    ON CONFLICT DO NOTHING`, [config.labId, code]);
  return (await owner.query('SELECT id FROM warehouses WHERE laboratory_id=$1 AND code=$2', [config.labId, code])).rows[0].id;
}
if (config.environment !== 'desarrollo' || !/_test_/.test(config.db.database)) {
  throw new Error('Las pruebas erp requieren APP_ENV=desarrollo y ERP_DB_NAME=innovatech_erp_local_test_<caso> (base migrada y sembrada).');
}
export const owner = new pg.Pool(ownerDb(config));
export const USERS = {
  admin: 'a0000000-0000-4000-8000-000000000001', coordinador: 'a0000000-0000-4000-8000-000000000002', tecnico: 'a0000000-0000-4000-8000-000000000003',
  calidad: 'a0000000-0000-4000-8000-000000000004', almacen: 'a0000000-0000-4000-8000-000000000005', logistica: 'a0000000-0000-4000-8000-000000000006',
  finanzas: 'a0000000-0000-4000-8000-000000000007', direccion: 'a0000000-0000-4000-8000-000000000008', recepcion: 'a0000000-0000-4000-8000-000000000009', mensajero: 'a0000000-0000-4000-8000-000000000012',
  // Solo de pruebas: cuenta de SOLO LECTURA (el antiguo perfil de Dirección, antes de la respuesta 42 del 2026-10-22, cuando
  // Dirección pasó a tener todos los permisos). Sirve para probar que quien solo consulta no puede escribir ni decidir.
  lectura: 'a0000000-0000-4000-8000-0000000000fe',
};
const PERMISOS_LECTURA = ['ordenes.leer', 'produccion.leer', 'calidad.leer', 'inventario.leer', 'equipos.leer', 'logistica.leer', 'finanzas.leer',
  'dentistas.leer', 'inteligencia.leer', 'configuracion.leer', 'auditoria.leer', 'ordenes.economia'];
async function asegurarLectura() {
  const rol = 'a0000000-0000-4000-8000-0000000000ff';
  await owner.query("INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,'Solo lectura (prueba)') ON CONFLICT DO NOTHING", [config.labId, rol]);
  for (const p of PERMISOS_LECTURA) {
    await owner.query(`INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)
      SELECT $1,$2,$3,$4,'laboratorio',NULL WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE laboratory_id=$2 AND role_id=$3 AND permission=$4)`,
      [randomUUID(), config.labId, rol, p]);
  }
  await owner.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'Lectura (prueba)') ON CONFLICT DO NOTHING", [config.labId, USERS.lectura]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [config.labId, USERS.lectura, rol]);
}
// Sesión sintética explícita para un usuario sembrado (no sustituye la prueba OIDC del navegador).
export async function sesion(user) {
  if (user === 'lectura') await asegurarLectura();
  const token = secret(), csrf = secret();
  await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",
    [digest(token), config.labId, USERS[user] ?? user, csrf]);
  return {token, csrf, user: USERS[user] ?? user};
}
// ── Carreras reales (TRX-04, auditoría del 2026-10-06) ─────────────────────────────────────────────────────────────
// La API serializa las peticiones de una MISMA sesión: cada petición actualiza last_seen_at de su sesión (onRequest) y un
// comando en curso retiene esa fila FOR SHARE (authFor), así que la segunda petición de la misma sesión espera en `sessions`
// y nunca llega al candado de negocio que la prueba dice ejercitar. Una carrera de verdad lanza cada petición concurrente
// con su propia sesión (sesion() crea una nueva en cada llamada, también para el mismo usuario) y comprueba DÓNDE espera la
// que llega segunda.
//
// Conexiones del runtime de ESTA base que esperan un bloqueo (wait_event_type 'Lock'):
//  · query: la sentencia que espera (espacios normalizados); evento: el bloqueo que espera (transactionid, tuple, advisory…);
//  · por: los pid que la bloquean (pg_blocking_pids);
//  · tablas: las tablas de las filas por las que espera (su bloqueo de tupla en pg_locks, que una conexión solo retiene
//    mientras espera esa fila) y 'advisory' si espera un bloqueo consultivo (stock_key_lock). Una petición que espera en su
//    sesión muestra 'sessions'.
export async function esperasDeBloqueo() {
  return (await owner.query(`SELECT a.pid,regexp_replace(a.query,'\\s+',' ','g') AS query,a.wait_event AS evento,pg_blocking_pids(a.pid) AS por,
      coalesce((SELECT array_agg(DISTINCT CASE WHEN l.locktype='tuple' THEN l.relation::regclass::text ELSE l.locktype END) FROM pg_locks l
        WHERE l.pid=a.pid AND (l.locktype='tuple' OR l.locktype='advisory' AND NOT l.granted)),'{}') AS tablas
    FROM pg_stat_activity a WHERE a.datname=current_database() AND a.usename=$1 AND a.wait_event_type='Lock' ORDER BY a.pid`, [config.db.user])).rows;
}
const describirEspera = e => ({pid: e.pid, query: e.query.slice(0, 140), evento: e.evento, por: e.por, tablas: e.tablas});
// Espera (hasta `ms`) a que `n` conexiones del runtime esperen un bloqueo que cumpla `filtro` y las devuelve; si no ocurre,
// falla mostrando dónde esperaba cada conexión. Sondeo del estado observado, nunca una pausa fija como evidencia.
export async function esperarBloqueadas(filtro, {n = 1, ms = 4000, que = 'conexiones esperando un bloqueo'} = {}) {
  const t0 = Date.now();
  for (;;) {
    const todas = await esperasDeBloqueo();
    const hit = todas.filter(filtro);
    if (hit.length >= n) return hit;
    if (Date.now() - t0 > ms) assert.fail(`sin ${n} ${que} en ${ms} ms; esperas observadas: ${JSON.stringify(todas.map(describirEspera))}`);
    await new Promise(r => setTimeout(r, 20));
  }
}
// La espera ocurre en el candado de negocio esperado y no en la sesión del usuario: `sentencia` es una expresión regular
// sobre la consulta que espera; `tabla`, si se indica, la tabla de la fila esperada (o 'advisory'); `evento`, el bloqueo.
export function afirmarEsperaEn(espera, {sentencia, tabla = null, evento = null}, que = 'la segunda petición') {
  const d = JSON.stringify(describirEspera(espera));
  assert.ok(!espera.tablas.includes('sessions') && !/\bsessions\b/.test(espera.query),
    `${que} espera en su sesión (misma sesión: TRX-04), no en el candado de negocio: ${d}`);
  assert.match(espera.query, sentencia, `${que} espera en otra sentencia: ${d}`);
  if (tabla) assert.ok(espera.tablas.includes(tabla), `${que} no espera una fila de ${tabla}: ${d}`);
  if (evento) assert.equal(espera.evento, evento, `${que} espera otro bloqueo: ${d}`);
}

// Opciones de createApp que usan las pruebas del núcleo: dispatcher, afterWork, afterMovement, afterReceptionMovement,
// clock, eventStates (costuras para inyectar fallas, relojes y estados intermedios).
export async function nuevaApp(opciones = {}) {return createApp(config, opciones);}
export async function nuevaAppListasSinAtraso(opciones = {}) {return createApp(configListasSinAtraso, opciones);}
export function cliente(app) {
  const headers = (s, extra = {}) => ({cookie: `innovatech_session=${s.token}`, origin: config.origin, 'x-csrf-token': s.csrf, ...extra});
  const json = r => (String(r.headers['content-type'] ?? '').includes('json') ? r.json() : r.body);
  return {
    async get(s, url) {const r = await app.inject({url, headers: headers(s)}); return {status: r.statusCode, body: json(r)};},
    async post(s, url, body, {key = randomUUID(), extraHeaders = {}} = {}) {
      const r = await app.inject({method: 'POST', url, payload: body, headers: headers(s, {'idempotency-key': key, ...extraHeaders})});
      return {status: r.statusCode, body: json(r), key};
    },
    async raw(s, opts) {const r = await app.inject({...opts, headers: headers(s, opts.headers ?? {})}); return {status: r.statusCode, body: json(r), headers: r.headers};},
  };
}
// Alta real de una orden (contrato v2) capturada por Recepción para el cliente indicado.
export async function capturarOrden(http, recepcion, {customerCode = 'CLN-001', patient = 'Paciente de prueba · SINTÉTICO', variant = 'Corona de zirconio · EJEMPLO', quantity = '1',
  works = null, emitirEvento = true, limiteFixtureS = null} = {}) {
  const ctx = (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code=$3`, [config.labId, USERS.recepcion, customerCode])).rows[0];
  const dentist = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1', [config.labId, ctx.customer_id])).rows[0].dentist_id;
  // Respuesta 26 (David 2026-10-22): con sucursales activas la sucursal del dentista es obligatoria. Otras pruebas de la suite comparten la base y pueden
  // haber dado de alta sucursales en las clínicas de la semilla; el ayudante vincula al dentista a una vigente solo si le falta (si no hay sucursales no toca nada).
  await owner.query('UPDATE customer_dentists SET customer_branch_id=(SELECT id FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY id LIMIT 1) WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3 AND customer_branch_id IS NULL AND EXISTS(SELECT 1 FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 AND active)', [config.labId, ctx.customer_id, dentist]);
  // Uno o varios trabajos, cada uno por el nombre visible de su variante (la semilla tiene varias con el mismo esquema).
  const pedidos = works ?? [{variant, quantity}];
  const lineas = [];
  for (const w of pedidos) {
    const item = (await owner.query(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version FROM catalog_items i
      JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`, [config.labId, w.variant])).rows[0];
    if (!item) throw new Error(`variante inexistente en la semilla: ${w.variant}`);
    lineas.push({client_work_key: randomUUID(), category: item.category, catalog_item_id: item.id, catalog_item_version: String(item.current_version),
      quantity: w.quantity ?? '1', unit: item.unit, details_schema_version: item.details_schema_version, details: {}});
  }
  const r = await http.post(recepcion, '/api/v1/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: patient, requesting_dentist_id: dentist}, works: lineas}, {extraHeaders: {'x-order-context': ctx.context_id}});
  if (r.status !== 201) throw new Error(`alta fallida ${r.status} ${JSON.stringify(r.body)}`);
  const workIds = (await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY id', [config.labId, r.body.order_id])).rows.map(x => x.id);
  // (decisión 35, 2026-10-21) La ruta heredada ya no emite `orden_enviada`: el ayudante lo registra con la misma forma y la misma
  // demanda congelada que emitía la ruta, para que las pruebas de inventario, custodia y surtido sigan teniendo su punto de partida.
  if (!emitirEvento) return {orderId: r.body.order_id, customerId: ctx.customer_id, contextId: ctx.context_id, workIds, operationId: r.key};
  const porPosicion = (await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY position', [config.labId, r.body.order_id])).rows.map(x => x.id);
  const cong = lineas.map((l, i) => ({client_work_key: l.client_work_key, work_id: porPosicion[i], work_revision: '1', category: l.category, catalog_item_id: l.catalog_item_id,
    catalog_item_version: l.catalog_item_version, quantity: l.quantity}));
  const demand = await demandSnapshot(owner, config, cong);
  // `limiteFixtureS`: solo para órdenes enormes (p. ej. 200 trabajos × 60 líneas). Este INSERT es preparación del fixture hecha por el
  // dueño, no la conducta bajo prueba, y su disparador inventory_work_demand_on_event recalcula la demanda de cada trabajo releyendo
  // el contenido completo del evento (coste cuadrático en CPU: ~3,5 s en un Mac, más en el runner de CI), así que el límite de 10 s
  // de la conexión puede agotarse sin que haya fallo alguno del producto. Las lecturas y comandos de la API siguen con su límite.
  const params = [config.labId, randomUUID(), r.body.order_id, USERS.recepcion, r.key, {work_ids: porPosicion, demand, warehouse_id: await almacenPredeterminado(owner, config, {requerido: true}),
    contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id}];
  const insertar = "INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',1,'2',$6)";
  if (limiteFixtureS === null) await owner.query(insertar, params);
  else {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SET LOCAL statement_timeout='${Number(limiteFixtureS)}s'`);
      await c.query(insertar, params);
      await c.query('COMMIT');
    } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  }
  return {orderId: r.body.order_id, customerId: ctx.customer_id, contextId: ctx.context_id, workIds, operationId: r.key};
}

// Decisión 35 (David, 2026-10-21): la demanda nace al aprobar. Las pruebas de corrección y de material surtido a una orden devuelta
// necesitan el estado previo (demanda emitida al capturar, orden aún en revisión): este ayudante registra `orden_enviada` con la
// demanda congelada de los trabajos vigentes de la orden, igual que lo hacía la ruta heredada.
export async function emitirDemandaLegada(orderId, operationId) {
  const {rows: ws} = await owner.query(`SELECT w.id,w.position,v.catalog_item_id,v.catalog_item_version::text AS catalog_item_version,v.quantity::text AS quantity,
    (SELECT i.category FROM catalog_items i WHERE i.laboratory_id=w.laboratory_id AND i.id=v.catalog_item_id) AS category,v.work_revision::text AS work_revision FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`, [config.labId, orderId]);
  const cong = ws.map(w => ({client_work_key: randomUUID(), work_id: w.id, work_revision: w.work_revision, category: w.category, catalog_item_id: w.catalog_item_id,
    catalog_item_version: w.catalog_item_version, quantity: w.quantity}));
  const demand = await demandSnapshot(owner, config, cong);
  const {rows: [o]} = await owner.query('SELECT customer_id,capture_context_id AS context_id FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, orderId]);
  await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',1,'2',$6)",
    [config.labId, randomUUID(), orderId, USERS.recepcion, operationId, {work_ids: ws.map(w => w.id), demand, warehouse_id: await almacenPredeterminado(owner, config, {requerido: true}),
      contract_version: '2', customer_id: o?.customer_id ?? null, context_id: o?.context_id ?? null}]);
}

// Aprobación de la orden por Coordinación con la fecha compromiso sugerida (D1: la reserva nace aquí).
export async function aprobarOrden(http, coordinador, orderId, {incorporar = false, fecha = null, priority = 'normal'} = {}) {
  const d = (await http.get(coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority,
    committed_due_date: fecha ?? q.suggested_committed_due_date, incorporar});
  if (r.status !== 200) throw new Error(`aprobación fallida ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

// Procesa con el despachador los eventos pendientes de una orden (reservas de material), con el pool del runtime.
export async function procesarEventos(runtime, orderId, {config: cfg = config} = {}) {
  const ids = (await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND quarantined_at IS NULL ORDER BY sequence',
    [config.labId, orderId])).rows.map(r => r.id);
  if (!ids.length) return {published: 0};
  const errores = [];
  const s = await createDispatcher(runtime, cfg, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e)}).tick();
  if (errores.length) throw errores[0];
  return s;
}

// Orden capturada, aprobada y con su demanda procesada: el punto de partida de surtido, recepción y resoluciones.
export async function ordenAprobadaYReservada(http, runtime, {recepcion, coordinador}, opciones = {}) {
  const o = await capturarOrden(http, recepcion, opciones);
  await aprobarOrden(http, coordinador, o.orderId, opciones);
  await procesarEventos(runtime, o.orderId);
  return o;
}

// DEC-5 (David, 2026-10-05): ver pagos y costos es el rol «Pagos y costos», que el administrador asigna por usuario; la semilla de
// desarrollo no se lo da a nadie (antes a Recepción; David, 2026-12-08). Las pruebas de funciones de pagos o costos con otro perfil se lo otorgan como lo haría el
// administrador (comando real asignarRol) y se lo retiran al terminar; los valores de fábrica los prueba pagos-costos.test.js.
// Desde el 2026-12-18 Administración de fábrica trae «Pagos y costos» (David). Para probar a quien aprueba compras sin ver costos
// (un rol que arme el laboratorio, AUD-21/AUD-34), una cuenta sintética con los permisos del rol Administración menos esos cinco.
export async function sesionAdminSinCostos() {
  const rol = 'a0000000-0000-4000-8000-0000000000fd', uid = 'a0000000-0000-4000-8000-0000000000fc';
  await owner.query("INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,'Administración sin costos (prueba)') ON CONFLICT DO NOTHING", [config.labId, rol]);
  await owner.query(`INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)
    SELECT gen_random_uuid(),$1,$2,rp.permission,'laboratorio',NULL FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND r.label='Administración del laboratorio' AND rp.permission<>ALL($3::text[])
      AND NOT EXISTS(SELECT 1 FROM role_permissions x WHERE x.laboratory_id=$1 AND x.role_id=$2 AND x.permission=rp.permission)`, [config.labId, rol, PAGOS_Y_COSTOS]);
  await owner.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'Administración sin costos (prueba)') ON CONFLICT DO NOTHING", [config.labId, uid]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [config.labId, uid, rol]);
  return sesion(uid);
}
// Al terminar la suite, la cuenta se queda sin su rol: no aparece como responsable ni destinataria en las suites que comparten la base.
export async function cerrarAdminSinCostos() {
  await owner.query('DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2', [config.labId, 'a0000000-0000-4000-8000-0000000000fc']);
}
export async function pagosYCostos(http, admin, users, miembro = true) {
  const rol = (await owner.query("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos'", [config.labId])).rows[0]?.id;
  if (!rol) throw new Error('falta el rol de fábrica «Pagos y costos»');
  for (const u of users) {
    if (u === 'lectura') await asegurarLectura();
    const id = USERS[u] ?? u;
    // Nadie se asigna roles a sí mismo (AUTOMODIFICACION_NO_PERMITIDA): a la cuenta de Administración se lo daría otro
    // administrador; la prueba lo deja así directamente.
    if (id === admin.user) {
      await owner.query(miembro ? 'INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING'
        : 'DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 AND role_id=$3', [config.labId, id, rol]);
      continue;
    }
    const r = await http.post(admin, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: rol, miembro});
    if (r.status !== 200) throw new Error(`asignarRol ${u}: ${r.status} ${JSON.stringify(r.body)}`);
  }
}
