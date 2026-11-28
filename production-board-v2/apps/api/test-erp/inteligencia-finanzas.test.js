import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos} from './helpers.js';

// Inteligencia ↔ Finanzas fase 2: el costo directo y el margen de contribución de BI son el cálculo de Finanzas
// (dominio/rentabilidad.js) sobre la misma ventana, y su bloque de cuentas por pagar es el resumen de Finanzas · CxP.
// Mismas reglas de visibilidad: el margen exige ventas, costos de inventario y nómina.
let app, http;
const S = {};
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const kpi = (d, id) => d.kpis.find(k => k.id === id);
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'direccion', 'coordinador']) S[u] = await sesion(u);
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});
const CON_PAGOS = ['admin', 'direccion'];
// Usuario sintético con permisos explícitos (alcance laboratorio).
async function usuarioCon(permisos) {
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [config.labId, id, `Prueba BI-Finanzas ${id.slice(0, 6)} · SINTÉTICO`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), config.labId, id, p]);
  }
  return sesion(id);
}

test('costo directo y margen: los indicadores de Inteligencia coinciden con Finanzas · Rentabilidad en la misma ventana', async () => {
  const bi = ok(await http.get(S.admin, '/api/v1/inteligencia/rentabilidad?periodo=90d'));
  const {desde, hasta} = bi.periodo;
  const fin = ok(await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=${desde}&hasta=${hasta}`)).totales;
  const costo = kpi(bi, 'rentabilidad.costo_directo'), margen = kpi(bi, 'rentabilidad.margen_contribucion'), pct = kpi(bi, 'rentabilidad.margen_pct');
  assert.match(costo.cobertura, new RegExp(`^${fin.con_margen} de ${fin.ordenes} orden`));
  if (fin.con_margen > 0) {
    const suma = (await owner.query('SELECT ($1::numeric+$2::numeric)::numeric(14,2)::text AS v', [fin.material_con_margen, fin.mano_obra_con_margen])).rows[0].v;
    assert.deepEqual([costo.valor, margen.valor, pct.valor], [suma, fin.margen, fin.margen_pct]);
    assert.equal(bi.costos.estado, 'ok');
    assert.ok(bi.costos.menor_margen.length > 0 && bi.costos.menor_margen.every(o => o.margen !== null));
  } else {
    assert.deepEqual([costo.estado, margen.estado, pct.estado], ['sin_datos', 'sin_datos', 'sin_datos']);
  }
  // Detalle de hechos: exactamente las órdenes con costos completos de esa ventana.
  const h = ok(await http.get(S.admin, '/api/v1/inteligencia/hechos?kpi=rentabilidad.margen_contribucion&periodo=90d'));
  assert.equal(h.estado, 'ok');
  assert.equal(h.filas.length, fin.con_margen);
});

test('visibilidad: sin nómina el costo y el margen quedan restringidos (el ingreso no); sin economía, todo el módulo económico', async () => {
  const sinNomina = await usuarioCon(['inteligencia.leer', 'ordenes.economia', 'inventario.costos']);
  const d = ok(await http.get(sinNomina, '/api/v1/inteligencia/rentabilidad?periodo=90d'));
  for (const id of ['rentabilidad.costo_directo', 'rentabilidad.margen_contribucion', 'rentabilidad.margen_pct']) {
    assert.equal(kpi(d, id).estado, 'restringido', id);
    assert.equal(kpi(d, id).valor, null);
  }
  assert.equal(d.costos.estado, 'restringido');
  assert.notEqual(kpi(d, 'rentabilidad.ingreso_cargado').estado, 'restringido', 'el ingreso sí es visible con economía');
  assert.equal((await http.get(sinNomina, '/api/v1/inteligencia/hechos?kpi=rentabilidad.margen_pct&periodo=90d')).status, 403);
  const salud = ok(await http.get(sinNomina, '/api/v1/inteligencia/salud'));
  assert.equal(salud.fuentes.finanzas_f2.restringida, true);
  assert.equal(salud.fuentes.cxp.restringida, true, 'sin finanzas.leer ni finanzas.cxp');
  assert.equal((await http.get(S.coordinador, '/api/v1/inteligencia/rentabilidad?periodo=90d')).status, 403);
});

test('cuentas por pagar: el bloque de Inteligencia es el resumen de Finanzas · CxP; la salud del dato ya no marca fuentes pendientes', async () => {
  const bi = ok(await http.get(S.admin, '/api/v1/inteligencia/finanzas?periodo=30d'));
  const {hoy, ...resumen} = ok(await http.get(S.admin, '/api/v1/finanzas/cxp/resumen'));
  assert.equal(hoy, bi.hoy);
  const {estado, ...cxp} = bi.cxp;
  assert.equal(estado, 'ok');
  assert.deepEqual(cxp, resumen);
  // AUD-40: quien solo lee Finanzas recibe el bloque sin lo que sale de los precios de compra, igual que en Finanzas › Compras y CxP.
  const lector = await usuarioCon(['inteligencia.leer', 'finanzas.leer']);
  const {estado: estadoLector, ...cxpLector} = ok(await http.get(lector, '/api/v1/inteligencia/finanzas?periodo=30d')).cxp;
  const {hoy: hoyLector, ...resumenLector} = ok(await http.get(lector, '/api/v1/finanzas/cxp/resumen'));
  assert.deepEqual([estadoLector, typeof hoyLector, cxpLector], ['ok', 'string', resumenLector]);
  assert.deepEqual([cxpLector.comprometido, cxpLector.recibido_sin_factura, cxpLector.por_conciliar], [null, null, null]);
  const s = ok(await http.get(S.admin, '/api/v1/inteligencia/salud'));
  for (const f of ['cxp', 'finanzas_f2']) {
    assert.equal(s.fuentes[f].conectada, true, f);
    assert.equal(s.fuentes[f].restringida, false, f);
  }
});
