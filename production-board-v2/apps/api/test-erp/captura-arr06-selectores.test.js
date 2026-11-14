import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, nuevaApp, cliente, sesion} from './helpers.js';

// ARR-06 (David, 2026-11-09): los selectores de dentista buscan en el servidor, con límite, sin cargar la lista completa.
const TOTAL = 60;
let app, http, clinic, otherClinic, dentistIds, otherDentistIds, recepcion, global, portal;
const lab = config.labId;
const buscar = (actor, query = '') => http.raw(actor.session, {
  url: `/api/v1/captura/dentistas?context_id=${actor.context}${query}`, headers: {'x-order-context': actor.context}});

before(async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    clinic = randomUUID(); otherClinic = randomUUID();
    for (const [id, name] of [[clinic, 'Clínica ARR06 A SINTÉTICA'], [otherClinic, 'Clínica ARR06 B SINTÉTICA']])
    { await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic',$3)", [lab, id, name]);
      // Con perfil, como todo cliente real: otras pruebas del grupo eligen el primer cliente activo y, sin perfil, fallaban
      // al azar cuando el UUID de esta clínica quedaba antes que los sembrados.
      await c.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status) VALUES($1,$2,$3,'activo')", [lab, id, `ARR06-${id.slice(0, 8)}`]); }
    dentistIds = []; otherDentistIds = [];
    for (let i = 0; i < TOTAL + 5; i++) {
      const id = randomUUID(), own = i < TOTAL;
      // Los primeros 5 llevan «Ñandú» con acento para probar la búsqueda sin acentos ni mayúsculas.
      const name = `${i < 5 ? 'Ñandú' : 'Dentista'} Arr06 ${String(i).padStart(3, '0')} SINTÉTICO`;
      await c.query('INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, name]);
      await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active) VALUES($1,$2,$3,true)', [lab, own ? clinic : otherClinic, id]);
      (own ? dentistIds : otherDentistIds).push(id);
    }
    const mk = async (kind, user, customer, dentist, duty) => {
      const context = randomUUID();
      await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty) VALUES($1,$2,$3,$4,$5,$6,$7)', [lab, context, user, kind, customer, dentist, duty]);
      for (const permission of ['orders.read', 'orders.create'])
        await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab, context, permission]);
      return context;
    };
    portal = {context: await mk('clinic_admin', USERS.logistica, clinic, null, null)};
    await c.query('COMMIT');
  } catch (error) {await c.query('ROLLBACK'); throw error;} finally {c.release();}
  app = await nuevaApp({dispatcher: false}); http = cliente(app);
  portal.session = await sesion(USERS.logistica);
  recepcion = await sesion(USERS.recepcion);
  const listed = await http.get(recepcion, '/api/v1/order-contexts');
  const item = listed.body.items.find(i => i.capture_all_customers);
  assert.ok(item, 'recepción tiene contexto global');
  global = {context: item.context_id, session: recepcion};
});
after(async () => {await app?.close(); await owner.end();});

test('captura: un cliente con más dentistas que el límite devuelve solo el límite y sin la lista completa', async () => {
  const por_defecto = await buscar(portal);
  assert.equal(por_defecto.status, 200, JSON.stringify(por_defecto.body));
  assert.equal(por_defecto.body.items.length, 20, 'límite por defecto 20');
  const cincuenta = await buscar(portal, '&limit=50');
  assert.equal(cincuenta.body.items.length, 50);
  assert.equal((await buscar(portal, '&limit=51')).status, 400, 'el límite máximo es 50');
  assert.equal((await buscar(portal, '&limit=0')).status, 400);
  const refs = await http.raw(portal.session, {url: `/api/v1/captura/referencias?context_id=${portal.context}`, headers: {'x-order-context': portal.context}});
  assert.equal(refs.status, 200);
  assert.ok(!('dentists' in refs.body) && !('doctors' in refs.body), 'referencias ya no carga los dentistas');
});

test('captura: busca por texto sin acentos ni mayúsculas y nunca devuelve dentistas de otro cliente', async () => {
  const r = await buscar(portal, `&q=${encodeURIComponent('NANDU')}&limit=50`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items.map(d => d.id).sort(), dentistIds.slice(0, 5).sort());
  const uno = await buscar(portal, `&q=${encodeURIComponent('arr06 042')}`);
  assert.deepEqual(uno.body.items.map(d => d.id), [dentistIds[42]]);
  const ajeno = await buscar(portal, `&q=${encodeURIComponent('arr06 062')}`);
  assert.deepEqual(ajeno.body.items, [], 'el dentista de otra clínica no aparece en el contexto de esta');
  const todos = await buscar(portal, '&limit=50');
  assert.ok(todos.body.items.every(d => dentistIds.includes(d.id)));
  // Un customer_id distinto al del contexto del portal se rechaza.
  assert.equal((await buscar(portal, `&customer_id=${otherClinic}`)).status, 403);
});

test('captura: el id fijado se resuelve aunque no esté en la primera página, y uno ajeno no', async () => {
  const fijado = dentistIds[TOTAL - 1];
  const primera = await buscar(portal, '&limit=20');
  assert.ok(!primera.body.items.some(d => d.id === fijado), 'no está en la primera página');
  const r = await buscar(portal, `&id=${fijado}`);
  assert.deepEqual(r.body.items.map(d => d.id), [fijado]);
  assert.deepEqual((await buscar(portal, `&id=${otherDentistIds[0]}`)).body.items, [], 'no resuelve a un dentista de otro cliente');
  assert.equal((await buscar(portal, '&id=no-es-uuid')).status, 400);
});

test('captura: recepción global filtra por cliente y por texto; sin cliente trae pares doctor-cliente', async () => {
  const delCliente = await buscar(global, `&customer_id=${otherClinic}&limit=50`);
  assert.equal(delCliente.status, 200, JSON.stringify(delCliente.body));
  assert.deepEqual(delCliente.body.items.map(d => d.id).sort(), otherDentistIds.slice().sort());
  assert.ok(delCliente.body.items.every(d => d.customer_id === otherClinic && d.customer_name));
  const global_ = await buscar(global, `&q=${encodeURIComponent('arr06 062')}`);
  assert.deepEqual(global_.body.items.map(d => [d.id, d.customer_id]), [[otherDentistIds[2], otherClinic]]);
  assert.equal((await buscar(global, '&limit=50')).body.items.length, 50, 'sin q también respeta el límite');
  
});

test('dentistas/buscar y usuarios-portal/dentistas: límite, texto, ids y permisos', async () => {
  const admin = await sesion('admin');
  const r = await http.get(admin, '/api/v1/dentistas/buscar?limit=50');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.items.length, 50);
  assert.equal((await http.get(admin, '/api/v1/dentistas/buscar?limit=51')).status, 400);
  const txt = await http.get(admin, `/api/v1/dentistas/buscar?q=${encodeURIComponent('nandu arr06')}&limit=50`);
  assert.deepEqual(txt.body.items.map(d => d.id).sort(), dentistIds.slice(0, 5).sort());
  const porId = await http.get(admin, `/api/v1/dentistas/buscar?ids=${dentistIds[59]},${otherDentistIds[0]}`);
  assert.deepEqual(porId.body.items.map(d => d.id).sort(), [dentistIds[59], otherDentistIds[0]].sort());
  const sinVinculo = await http.get(admin, `/api/v1/dentistas/buscar?q=arr06&excluir_cliente=${clinic}&limit=50`);
  assert.ok(sinVinculo.body.items.every(d => !dentistIds.includes(d.id)), 'excluye a los ya vinculados a esa clínica');
  // DP30: sin_cliente solo ofrece doctores sin ningún cliente activo (los únicos que se pueden vincular).
  const libres = await http.get(admin, '/api/v1/dentistas/buscar?sin_cliente=true&limit=50');
  assert.equal(libres.status, 200, JSON.stringify(libres.body));
  assert.ok(libres.body.items.every(d => d.vinculos.length === 0), 'ninguno con cliente activo');
  assert.ok(libres.body.items.every(d => !dentistIds.includes(d.id) && !otherDentistIds.includes(d.id)), 'excluye a los vinculados a cualquier clínica');
  assert.ok('vinculos' in r.body.items[0] && 'codigo' in r.body.items[0]);
  const opciones = await http.get(admin, '/api/v1/dentistas/opciones');
  assert.equal(opciones.status, 200);
  assert.ok(!('dentistas' in opciones.body), 'opciones ya no trae la lista completa de doctores');
  for (const name of ['tecnico', 'calidad']) assert.equal((await http.get(await sesion(name), '/api/v1/dentistas/buscar')).status, 403, name);

  const up = await http.get(admin, `/api/v1/captura/usuarios-portal/dentistas?customer_id=${clinic}&limit=50`);
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal(up.body.items.length, 50);
  assert.ok(up.body.items.every(d => d.customer_id === clinic));
  const up2 = await http.get(admin, `/api/v1/captura/usuarios-portal/dentistas?customer_id=${clinic}&q=${encodeURIComponent('Arr06 062')}`);
  assert.deepEqual(up2.body.items, [], 'no devuelve dentistas de otro cliente');
  const up3 = await http.get(admin, `/api/v1/captura/usuarios-portal/dentistas?customer_id=${clinic}&ids=${dentistIds[59]}`);
  assert.deepEqual(up3.body.items.map(d => d.id), [dentistIds[59]]);
  assert.equal((await http.get(admin, '/api/v1/captura/usuarios-portal/dentistas')).status, 400);
  assert.ok(!('dentistas' in (await http.get(admin, '/api/v1/captura/usuarios-portal/opciones')).body));
  assert.equal((await http.get(await sesion('tecnico'), `/api/v1/captura/usuarios-portal/dentistas?customer_id=${clinic}`)).status, 403);
});
