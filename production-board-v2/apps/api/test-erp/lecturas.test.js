import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {poolRuntime} from '../src/conexiones.js';

// Lecturas del tablero que sustituyen datos simulados del prototipo: sesión con roles, estructura con costos según
// permiso, unidades con último evento, registro de eventos con cursor, trazabilidad de material, catálogos técnicos,
// usuarios activos, avisos y lectura/no lectura.
let app, http;
const S = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'finanzas', 'recepcion', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

test('sesión: permisos de laboratorio, roles y puesto para presentar', async () => {
  const r = await http.get(S.tecnico, '/api/v1/session');
  assert.equal(r.status, 200);
  assert.ok(r.body.lab_capabilities.includes('produccion.operar'));
  assert.ok(!r.body.lab_capabilities.includes('ordenes.revisar'));
  assert.deepEqual(r.body.roles, ['Técnico de producción']);
  assert.equal(r.body.environment, 'desarrollo');
  const anon = await app.inject({url: '/api/v1/session'});
  assert.equal(anon.statusCode, 401);
});

test('estructura: los costos de referencia solo con permiso de economía o configuración', async () => {
  const tec = await http.get(S.tecnico, '/api/v1/produccion/estructura');
  assert.equal(tec.status, 200);
  assert.equal(tec.body.costs_visible, false);
  assert.equal(tec.body.settings['produccion.costos'], undefined);
  assert.ok(tec.body.settings['produccion.acciones_restriccion'].estaciones.diseno.length > 0);
  const fin = await http.get(S.finanzas, '/api/v1/produccion/estructura');
  assert.equal(fin.body.costs_visible, true);
  assert.equal(typeof fin.body.settings['produccion.costos'].costo_retrabajo_up, 'number');
  assert.equal((await http.get(S.recepcion, '/api/v1/produccion/estructura')).status, 200, 'recepción lee estructura por ordenes.leer');
});

test('unidades: último evento, evidencias, técnico y trabajos por incorporar con su variante', async () => {
  const r = await http.get(S.coordinador, '/api/v1/produccion/unidades');
  assert.equal(r.status, 200);
  const enFlujo = r.body.items.filter(u => u.status === 'en_flujo');
  assert.ok(enFlujo.length > 0);
  assert.ok(enFlujo.every(u => u.last_event && u.last_event.type && u.last_event.at));
  assert.ok(r.body.items.every(u => typeof u.evidence_count === 'number'));
  assert.ok(r.body.pending.length > 0 && r.body.pending.every(w => w.catalog_item_id && w.position >= 1), 'los trabajos por incorporar traen su variante para ubicar su ruta');
  assert.ok(!('amount_share' in r.body.items[0]), 'sin economía no hay importe por UP');
  const conEconomia = await http.get(S.direccion, '/api/v1/produccion/unidades');
  assert.ok(conEconomia.body.items.some(u => u.amount_share !== undefined));
});

test('historial: cierre diario de trabajo en proceso y entregas por hora', async () => {
  const r = await http.get(S.coordinador, '/api/v1/produccion/historial?dias=14');
  assert.equal(r.status, 200);
  assert.equal(r.body.days.length, 14);
  assert.ok(r.body.days.every(d => Number.isInteger(d.wip_close) && d.wip_close >= 0));
  assert.ok(Array.isArray(r.body.today_hourly));
  assert.equal((await http.get(S.coordinador, '/api/v1/produccion/historial?dias=0')).status, 400);
});

test('registro de eventos: filtros, búsqueda y cursor estable sin duplicados', async () => {
  const p1 = await http.get(S.coordinador, '/api/v1/produccion/eventos?limit=10');
  assert.equal(p1.status, 200);
  assert.equal(p1.body.items.length, 10);
  assert.ok(p1.body.next_cursor);
  assert.ok(p1.body.resumen.total >= p1.body.items.length);
  const p2 = await http.get(S.coordinador, `/api/v1/produccion/eventos?limit=10&cursor=${p1.body.next_cursor}`);
  assert.equal(p2.status, 200);
  const ids = new Set([...p1.body.items, ...p2.body.items].map(e => e.id));
  assert.equal(ids.size, 20, 'sin repetidos entre páginas');
  assert.ok(new Date(p1.body.items.at(-1).at) >= new Date(p2.body.items[0].at), 'orden descendente entre páginas');
  const otro = await http.get(S.coordinador, `/api/v1/produccion/eventos?limit=10&tipo=calidad&cursor=${p1.body.next_cursor}`);
  assert.equal(otro.status, 400);
  assert.equal(otro.body.code, 'CURSOR_INCOMPATIBLE');
  const calidad = await http.get(S.coordinador, '/api/v1/produccion/eventos?tipo=calidad&limit=50');
  assert.equal(calidad.status, 200);
  assert.ok(calidad.body.items.length > 0 && calidad.body.items.every(e => ['calidad_aprobada', 'calidad_rechazada', 'regreso', 'retrabajo_iniciado', 'retrabajo_completado'].includes(e.type)));
  // Grupos del filtro «Eventos» del Historial (SPEC-PRODUCCION RP-36): Inspección y Regresos y retrabajo, cada uno con sus tipos y
  // con todos los de la base (hasta el límite); «calidad» sigue siendo la unión de los dos.
  const GRUPO = {inspeccion: ['calidad_aprobada', 'calidad_rechazada'], regreso: ['regreso', 'retrabajo_iniciado', 'retrabajo_completado']};
  for (const [grupo, tipos] of Object.entries(GRUPO)) {
    const r = await http.get(S.coordinador, `/api/v1/produccion/eventos?tipo=${grupo}&limit=200`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.items.every(e => tipos.includes(e.type)), `${grupo}: ${JSON.stringify([...new Set(r.body.items.map(e => e.type))])}`);
    const n = (await owner.query(`SELECT count(*)::int AS n FROM production_unit_events WHERE laboratory_id=$1 AND type=ANY($2::text[])`, [config.labId, tipos])).rows[0].n;
    assert.ok(n > 0, `la semilla tiene eventos de ${grupo}`);
    assert.equal(r.body.items.length, Math.min(n, 200), `${grupo}: todos sus eventos`);
  }
  const union = await http.get(S.coordinador, '/api/v1/produccion/eventos?tipo=calidad&limit=200');
  const ambos = await http.get(S.coordinador, '/api/v1/produccion/eventos?tipo=inspeccion,regreso&limit=200');
  assert.deepEqual(union.body.items.map(e => e.id), ambos.body.items.map(e => e.id), 'calidad = inspección + regresos y retrabajo');
  // Varios tipos a la vez (como pide el Historial: «Decisión» = calidad, entrega y excepción): la unión de sus eventos.
  const decisiones = await http.get(S.coordinador, '/api/v1/produccion/eventos?tipo=calidad,entrega,excepcion&limit=200');
  assert.equal(decisiones.status, 200, JSON.stringify(decisiones.body));
  const DECISION = ['calidad_aprobada', 'calidad_rechazada', 'regreso', 'retrabajo_iniciado', 'retrabajo_completado', 'lista', 'entregada', 'excepcion', 'cancelada'];
  assert.ok(decisiones.body.items.every(e => DECISION.includes(e.type)), JSON.stringify([...new Set(decisiones.body.items.map(e => e.type))]));
  assert.ok(decisiones.body.items.some(e => ['lista', 'entregada'].includes(e.type)), 'incluye entregas');
  const sql = (await owner.query(`SELECT count(*)::int AS n FROM production_unit_events WHERE laboratory_id=$1 AND type=ANY($2::text[])`, [config.labId, DECISION])).rows[0].n;
  assert.equal(decisiones.body.items.length, Math.min(sql, 200), 'devuelve la unión completa de esos eventos');
  assert.equal((await http.get(S.coordinador, '/api/v1/produccion/eventos?tipo=calidad,otro')).status, 400);
  // PRU-12: se busca un folio que SÍ tiene eventos (el del evento más reciente; OT-0001 de la semilla no tiene ninguno, y la
  // búsqueda vacía pasaba por «todo lo devuelto coincide»). Una búsqueda rota, sin resultados, ahora falla.
  const folio = p1.body.items[0].folio;
  const busqueda = await http.get(S.coordinador, `/api/v1/produccion/eventos?q=${encodeURIComponent(folio)}&limit=50`);
  assert.equal(busqueda.status, 200);
  assert.ok(busqueda.body.items.some(e => e.folio === folio), `la búsqueda devuelve eventos del folio buscado (${folio})`);
  assert.ok(busqueda.body.items.every(e => e.folio.includes(folio) || e.unit_code.includes(folio)));
  assert.equal((await http.get(S.recepcion, '/api/v1/produccion/eventos')).status, 200);
  const sinPermiso = await sesion('a0000000-0000-4000-8000-000000000005');
  assert.equal((await http.get(sinPermiso, '/api/v1/produccion/eventos')).status, 200, 'almacén tiene produccion.leer');
});

test('trazabilidad de material por UP: movimientos con lote y demanda pendiente', async () => {
  // La semilla ya procesó la demanda de sus órdenes; las que crearon otras pruebas se procesan con el consumidor real de
  // reservas (como el servidor).
  const runtime = poolRuntime(config, {max: 2});
  const errores = [];
  const d = createDispatcher(runtime, config, {batch: 50, onError: e => errores.push(e)});
  await d.tick();
  await runtime.end();
  assert.deepEqual(errores.map(e => e.code), [], 'ningún evento de la semilla falla en el consumidor');
  const r = await http.get(S.coordinador, '/api/v1/produccion/trazabilidad');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.items));
  assert.ok(r.body.pendientes.length > 0, 'las órdenes activas tienen reservas sin surtir');
  assert.ok(r.body.pendientes.every(p => p.unit_code && p.sku_code && ['reservada', 'faltante'].includes(p.status)));
  // Permisos: exige produccion.leer u ordenes.leer (el detalle de la orden muestra sus materiales). Los nueve roles sintéticos
  // tienen ordenes.leer, así que el 403 se prueba con un usuario sintético que solo lee Logística.
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [config.labId, id, 'Solo Logística · SINTÉTICO']);
  await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,'logistica.leer','laboratorio',NULL)",
    [randomUUID(), config.labId, id]);
  assert.equal((await http.get(await sesion(id), '/api/v1/produccion/trazabilidad')).status, 403);
});

test('catálogos técnicos y usuarios activos: lectura para cualquier usuario interno', async () => {
  const cats = await http.get(S.tecnico, '/api/v1/catalogos-tecnicos/causas_retorno');
  assert.equal(cats.status, 200);
  assert.ok(cats.body.items.length > 0);
  assert.equal((await http.get(S.tecnico, '/api/v1/catalogos-tecnicos/NO-VALIDO')).status, 400);
  const users = await http.get(S.recepcion, '/api/v1/usuarios-activos');
  assert.equal(users.status, 200);
  assert.ok(users.body.items.length > 0 && users.body.items.every(u => u.id && u.display_name && Object.keys(u).length === 2), 'solo id y nombre');
  // Un dentista externo (sin permisos de laboratorio) no lee catálogos internos.
  const dentista = (await owner.query("SELECT u.id FROM users u JOIN user_identities i ON (i.laboratory_id,i.user_id)=(u.laboratory_id,u.id) WHERE i.subject='11111111-1111-4111-8111-111111111111'")).rows[0];
  if (dentista) {
    const s = await sesion(dentista.id);
    assert.equal((await http.get(s, '/api/v1/usuarios-activos')).status, 403);
  }
});

test('avisos: lectura por audiencia y marca de leído por usuario', async () => {
  const r = await http.get(S.direccion, '/api/v1/avisos?limit=5');
  assert.equal(r.status, 200);
  assert.ok(r.body.items.length > 0);
  const id = r.body.items[0].id;
  const marcar = await http.post(S.direccion, '/api/v1/avisos/lectura', {ids: [id], leido: true});
  assert.equal(marcar.status, 200);
  const despues = await http.get(S.direccion, '/api/v1/avisos?limit=5');
  assert.equal(despues.body.items.find(x => x.id === id).read, true);
  const otro = await http.get(S.admin, '/api/v1/avisos?limit=50');
  assert.equal(otro.body.items.find(x => x.id === id)?.read ?? false, false, 'la lectura es por usuario');
  assert.equal((await http.post(S.direccion, '/api/v1/avisos/lectura', {ids: [id], leido: false})).status, 200);
});

test('avisos: el filtro por tipo admite cada módulo que emite avisos (inventarios, nómina, destajo…) y solo devuelve ese módulo', async () => {
  // Los módulos de la base y los de los emisores conocidos que la semilla quizá no produjo.
  const deLaBase = (await owner.query('SELECT DISTINCT module FROM notifications WHERE laboratory_id=$1', [config.labId])).rows.map(r => r.module);
  const modulos = [...new Set([...deLaBase, 'orden', 'produccion', 'calidad', 'logistica', 'inventarios', 'finanzas', 'equipos', 'dentistas', 'nomina', 'destajo', 'sistema'])];
  // PRU-12: los módulos que Administración ve sin filtro (según la audiencia de cada aviso) deben devolver avisos con el
  // filtro; si no, un filtro roto pasaría por «todos son del módulo».
  const sinFiltro = await http.get(S.admin, '/api/v1/avisos?limit=100');
  const visibles = new Set(sinFiltro.body.items.map(n => n.module));
  assert.ok(visibles.size > 0, 'Administración ve avisos de la semilla');
  for (const m of modulos) {
    const r = await http.get(S.admin, `/api/v1/avisos?tipo=${m}&limit=100`);
    assert.equal(r.status, 200, `${m}: ${JSON.stringify(r.body)}`);
    if (visibles.has(m)) assert.ok(r.body.items.length > 0, `${m}: Administración ve avisos del módulo sin filtro`);
    assert.ok(r.body.items.every(n => n.module === m), m);
  }
  assert.equal((await http.get(S.admin, '/api/v1/avisos?tipo=otro')).status, 400);
});

void config;
