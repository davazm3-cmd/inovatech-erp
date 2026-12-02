import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {poolRuntime} from '../src/conexiones.js';

// CX-09 (David, 2026-11-30): el cliente «laboratorio» es solo una etiqueta. El filtro «independiente» del tablero de producción y de
// la lista de órdenes devuelve únicamente las de dentistas independientes. Sobre PostgreSQL real con los comandos reales.
let app, http, runtime;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

async function ordenEnProduccion(customerCode) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode, variant: 'Corona de zirconio · EJEMPLO', quantity: '1'});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'", [lab, orderId])).rows.map(x => x.id);
  if (ids.length) await createDispatcher(runtime, {...config, reservarAlCapturar: true}, {eventIds: ids, batch: ids.length + 1, onError: e => assert.fail(e.message)}).tick();
  const u = (await owner.query('SELECT code FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  assert.ok(u, 'la orden tiene unidades en producción');
  return {orderId, unitCode: u.code, folio: (await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].folio};
}

test('clinica=independiente: el tablero de producción y la lista de órdenes solo traen al independiente, no al cliente laboratorio', async () => {
  const codigoInd0 = (await owner.query("SELECT code FROM customer_profiles WHERE laboratory_id=$1 AND code LIKE 'IND-%' ORDER BY code LIMIT 1", [lab])).rows[0]?.code;
  assert.ok(codigoInd0, 'la semilla trae un cliente independiente');
  // Cliente «laboratorio» propio (el tipo no se cambia después de crearlo), con su propio dentista. El independiente también es propio:
  // capturarle una orden al de la semilla (IND-009, el «inactivo de 1 a 30 días» de Inteligencia) lo dejaría fuera de esa alerta en la
  // base compartida de la suite.
  const cliLab = randomUUID(), codigoLab = `LAB-${randomUUID().slice(0, 6).toUpperCase()}`;
  const cliInd = randomUUID(), codigoInd = `IND-${randomUUID().slice(0, 6).toUpperCase()}`;
  const base = (await owner.query("SELECT site_id FROM customer_profiles WHERE laboratory_id=$1 AND code=$2", [lab, codigoInd0])).rows[0];
  await owner.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'laboratorio','Laboratorio filtro CX-09 SINTÉTICO')", [lab, cliLab]);
  await owner.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status,phone,email,preferred_channels,credit_days,site_id,zone_code) VALUES($1,$2,$3,'activo','+52 00 0000 9999','lab-cx09@example.invalid','{whatsapp}',15,$4,'centro')", [lab, cliLab, codigoLab, base.site_id]);
  await owner.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'independent_dentist','Independiente filtro CX-09 SINTÉTICO')", [lab, cliInd]);
  await owner.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status,phone,email,preferred_channels,credit_days,site_id,zone_code) VALUES($1,$2,$3,'activo','+52 00 0000 9998','ind-cx09@example.invalid','{whatsapp}',15,$4,'centro')", [lab, cliInd, codigoInd, base.site_id]);
  const dentInd = randomUUID();
  await owner.query("INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,'Dr. Independiente CX-09 · SINTÉTICO')", [lab, dentInd]);
  await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3)', [lab, cliInd, dentInd]);
  const dent = randomUUID();
  await owner.query("INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,'Dr. Fresadora CX-09 · SINTÉTICO')", [lab, dent]);
  await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3)', [lab, cliLab, dent]);
  try {
    const ind = await ordenEnProduccion(codigoInd), labo = await ordenEnProduccion(codigoLab);
    const pagina = async (ruta, filtros) => {
      const cut = await http.post(S.coordinador, `${ruta}/consultas`, filtros);
      assert.equal(cut.status, 201, JSON.stringify(cut.body));
      const r = await http.get(S.coordinador, `${ruta}?consulta_id=${cut.body.consulta_id}&limit=50`);
      assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
      return JSON.stringify(r.body);
    };
    const tablero = f => pagina('/api/v1/produccion/tablero', {entregadas: true, ...f});
    assert.ok((await tablero({orden: ind.orderId, clinica: 'independiente'})).includes(ind.unitCode), 'el tablero trae la unidad del independiente');
    assert.ok((await tablero({orden: labo.orderId})).includes(labo.unitCode), 'sin filtro de clínica la unidad del laboratorio sí está');
    assert.ok(!(await tablero({orden: labo.orderId, clinica: 'independiente'})).includes(labo.unitCode), 'con clinica=independiente no trae la unidad del cliente laboratorio');
    const lista = f => pagina('/api/v1/tablero/ordenes', f);
    assert.ok((await lista({q: ind.folio, clinica: 'independiente'})).includes(ind.folio), 'la lista trae la orden del independiente');
    assert.ok((await lista({q: labo.folio})).includes(labo.folio), 'sin filtro de clínica la orden del laboratorio sí está');
    assert.ok(!(await lista({q: labo.folio, clinica: 'independiente'})).includes(labo.folio), 'con clinica=independiente no trae la orden del cliente laboratorio');
  } finally {
    // La semilla compartida no se toca: los clientes de prueba quedan inactivos.
    await owner.query('UPDATE customers SET active=false WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab, [cliLab, cliInd]]);
  }
});
