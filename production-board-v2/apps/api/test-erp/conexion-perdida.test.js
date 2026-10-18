// H-02 (auditoría técnica del 2026-10-06): una conexión que PostgreSQL corta no tumba el proceso de la API.
// Se cortan con pg_terminate_backend las conexiones del runtime en la base de PRUEBA, en dos momentos:
//  - en reposo: el pool tenía conexiones inactivas;
//  - en uso: un alta de orden está detenida a mitad de su transacción (costura afterWork).
// Sin oyentes de 'error' en el pool y en el cliente, node-postgres termina el proceso y este archivo falla entero.
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';

after(async () => {await owner.end();});

const cortarRuntime = async () => (await owner.query(`SELECT count(pg_terminate_backend(pid))::int AS n FROM pg_stat_activity
  WHERE datname=current_database() AND usename=$1`, [config.db.user])).rows[0].n;

// Espera, con tope, a que el evento de la conexión cortada llegue al proceso.
async function hasta(condicion, ms = 5000) {
  const fin = Date.now() + ms;
  while (!condicion()) {
    if (Date.now() > fin) return false;
    await new Promise(r => setTimeout(r, 25));
  }
  return true;
}

// Un alta de orden del contrato 2, con el cuerpo fijo para poder repetirla con la misma clave.
async function altaFija() {
  const ctx = (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp
    ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`, [config.labId, USERS.recepcion])).rows[0];
  const dentist = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',
    [config.labId, ctx.customer_id])).rows[0].dentist_id;
  const item = (await owner.query(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name='Corona de zirconio · EJEMPLO'`, [config.labId])).rows[0];
  const body = {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: 'Paciente conexión cortada · SINTÉTICO', requesting_dentist_id: dentist},
    works: [{client_work_key: randomUUID(), category: item.category, catalog_item_id: item.id, catalog_item_version: String(item.current_version),
      quantity: '1', unit: item.unit, details_schema_version: item.details_schema_version, details: {}}]};
  return {body, headers: {'x-order-context': ctx.context_id}};
}

test('una conexión inactiva cortada no tumba la API: queda registrada y la petición siguiente responde', async t => {
  const errores = [];
  t.mock.method(console, 'error', (...a) => {errores.push(a.join(' '));});
  const app = await nuevaApp();
  const http = cliente(app);
  const s = await sesion('coordinador');
  try {
    assert.equal((await http.get(s, '/api/v1/session')).status, 200);
    assert.ok(await cortarRuntime() >= 1, 'el pool tenía al menos una conexión inactiva');
    assert.ok(await hasta(() => errores.some(l => l.includes('"where":"pg-pool"'))), 'la conexión cortada queda registrada');
    assert.equal((await http.get(s, '/api/v1/session')).status, 200, 'la API sigue viva y abre otra conexión');
  } finally {
    await app.close();
  }
});

test('un comando a mitad de su transacción recibe 503, la API sigue viva y la misma clave se puede reintentar', async t => {
  const errores = [];
  t.mock.method(console, 'error', (...a) => {errores.push(a.join(' '));});
  let detener = true, avisarLlegada, soltar;
  const llego = new Promise(r => {avisarLlegada = r;}), suelto = new Promise(r => {soltar = r;});
  const app = await nuevaApp({afterWork: async () => {if (detener) {detener = false; avisarLlegada(); await suelto;}}});
  const http = cliente(app);
  const rec = await sesion('recepcion');
  const {body, headers} = await altaFija();
  const key = randomUUID();
  try {
    const primera = http.post(rec, '/api/v1/orders', body, {key, extraHeaders: headers});
    await llego;
    assert.ok(await cortarRuntime() >= 1, 'la conexión del alta estaba abierta');
    assert.ok(await hasta(() => errores.some(l => l.includes('"where":"pg-cliente-en-uso"'))), 'la conexión en uso cortada queda registrada');
    soltar();
    const r1 = await primera;
    assert.equal(r1.status, 503, JSON.stringify(r1.body));
    assert.equal(r1.body.code, 'SERVICIO_NO_DISPONIBLE');
    // Nada se confirmó: ni la clave ni la orden.
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [config.labId, key])).rows[0].n, 0);
    const r2 = await http.post(rec, '/api/v1/orders', body, {key, extraHeaders: headers});
    assert.equal(r2.status, 201, JSON.stringify(r2.body));
    // Repetir otra vez reproduce el mismo acuse: una sola orden.
    const r3 = await http.post(rec, '/api/v1/orders', body, {key, extraHeaders: headers});
    assert.equal(r3.status, 201);
    assert.equal(r3.body.order_id, r2.body.order_id);
    assert.equal((await owner.query("SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference='Paciente conexión cortada · SINTÉTICO'",
      [config.labId])).rows[0].n, 1);
  } finally {
    soltar();
    await app.close();
  }
});
