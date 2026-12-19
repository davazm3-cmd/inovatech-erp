import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, capturarOrden, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';

// D-9 (David, 2026-12-16): mientras una persona tenga artículos por contar a ciegas, los totales de Inventarios que ve
// (posiciones, lotes, valor, movimientos, reorden y reportes) dejan fuera esos artículos, con el aviso de total parcial. Los
// demás ven el total completo; al enviar el conteo, ella también. Sobre PostgreSQL real con los comandos reales.
let app, http;
const S = {};
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const CON_PAGOS = ['admin', 'almacen', 'coordinador'];

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'coordinador', 'recepcion']) S[u] = await sesion(u);
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {
  // La reserva faltante de preparación (sin evento de origen propio) no queda para otras suites ni para la auditoría de Inventarios.
  if (reserva) await owner.query('DELETE FROM stock_reservations WHERE laboratory_id=$1 AND id=$2', [config.labId, reserva]);
  await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});

const articulo = {code: null};
let reserva = null;
const fecha = async d => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [d])).rows[0].d;
async function ajuste(scope, payload) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...payload},
    reason: 'Prueba automatizada D-9 (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur.payload;
}
const get = async (s, url) => {
  const r = await http.get(s, url);
  assert.equal(r.status, 200, `${url}: ${JSON.stringify(r.body)}`);
  return r.body;
};
// Lecturas de otros módulos (Finanzas, Inteligencia, Configuración): si el rol no las ve, la cifra no aplica (null).
const opcional = async (s, url) => {
  const r = await http.get(s, url);
  if (r.status === 403) return null;
  assert.equal(r.status, 200, `${url}: ${JSON.stringify(r.body)}`);
  return r.body;
};
// Lo que una sesión ve en los totales: resumen, reportes del día, reorden y, si hay método de costeo, valor.
async function totales(s) {
  const hoy = await fecha(0);
  const res = await get(s, '/api/v1/inventario/resumen?dias=1');
  const rep = await get(s, `/api/v1/inventario/reportes?dia_desde=${hoy}&dia_hasta=${hoy}`);
  const reo = await get(s, '/api/v1/inventario/reorden');
  const val = await get(s, '/api/v1/inventario/valor');
  const fin = await opcional(s, '/api/v1/finanzas/inventario/valuacion');
  const intel = await opcional(s, '/api/v1/inteligencia/inventario');
  const alm = await opcional(s, '/api/v1/inventario/almacenes');
  // Estas lecturas también filtran; aquí se exige que respondan (sin error de parámetros) y su marca de total parcial.
  const mer = await get(s, '/api/v1/inventario/mermas');
  const dif = await get(s, '/api/v1/inventario/diferencias');
  const res2 = await get(s, '/api/v1/inventario/reservas');
  const difCsv = await http.get(s, '/api/v1/inventario/diferencias.csv');
  assert.equal(difCsv.status, 200);
  const pro = await get(s, '/api/v1/inventario/costos/procedencia');
  const ubi = alm ? await opcional(s, `/api/v1/inventario/almacenes/${ALMACEN_PRINCIPAL}/ubicaciones`) : null;
  const intelHoy = await opcional(s, '/api/v1/inteligencia/hoy');
  const falt = intel ? await opcional(s, '/api/v1/inteligencia/hechos?kpi=inventario.faltantes') : null;
  const existencias = await get(s, '/api/v1/inventario/existencias?limit=1');
  const saldos = await get(s, `/api/v1/inventario/saldos?fecha=${await fecha(0)}&limit=1`);
  const almDetalle = alm ? await opcional(s, `/api/v1/inventario/almacenes/${ALMACEN_PRINCIPAL}`) : null;
  const alertaDet = intelHoy ? await opcional(s, '/api/v1/inteligencia/alertas/materiales_faltantes') : null;
  const reordenDet = intelHoy ? await opcional(s, '/api/v1/inteligencia/alertas/skus_reorden') : null;
  const porFaltarDet = intelHoy ? await opcional(s, '/api/v1/inteligencia/alertas/material_por_faltar') : null;
  const productividad = intel ? await opcional(s, '/api/v1/inteligencia/productividad') : null;
  // Una pestaña sin cifras de Inventarios no lleva la marca, ni para quien cuenta.
  const produccion = intel ? await opcional(s, '/api/v1/inteligencia/produccion') : null;
  const faltantesHechos = falt ? falt.filas.filter(f => f.sku === articulo.code).length : null;
  const alertaFaltantes = intelHoy?.alertas?.items?.find(a => a.tipo === 'materiales_faltantes')?.conteo ?? (intelHoy?.alertas?.configurada ? 0 : null);
  const kpi = id => intel ? Number(intel.kpis.find(k => k.id === id)?.valor ?? NaN) : null;
  return {
    posiciones: res.totals.posiciones, lotes: res.totals.lotes, movimientos: res.movimientos.periodo,
    disponibles: res.by_state.find(x => x.state === 'disponible').posiciones,
    movimientos_reporte: rep.movimientos_por_tipo.reduce((n, x) => n + x.movimientos, 0),
    reorden: reo.counts.critico + reo.counts.reorden + reo.counts.ok, puntos_resumen: res.reorden.puntos,
    valor_posiciones: val.by_warehouse.reduce((n, x) => n + x.posiciones, 0), valor_sin_costo: val.totals.posiciones_sin_costo,
    finanzas_posiciones: fin?.totals.posiciones ?? null, finanzas_skus: fin?.totals.skus ?? null,
    inteligencia_lotes: kpi('inventario.lotes'), inteligencia_faltantes: kpi('inventario.faltantes'), faltantes_hechos: faltantesHechos,
    alerta_faltantes: alertaFaltantes, reservas_faltantes: res2.counts.faltante ?? 0, resumen_faltantes: res.alertas.reservas_faltantes, almacen_skus: alm ? alm.items.reduce((n, x) => n + x.skus, 0) : null,
    parcial: [res.partial_total, rep.partial_total, reo.partial_total, val.partial_total, mer.partial_total, dif.partial_total, res2.partial_total, pro.partial_total ?? null,
      fin?.partial_total ?? null, intel?.partial_total ?? null, alm?.partial_total ?? null, ubi?.partial_total ?? null,
      falt?.partial_total ?? null, existencias.partial_total, saldos.partial_total,
      almDetalle?.partial_total ?? null, alertaDet?.partial_total ?? null, intelHoy?.partial_total ?? null, reordenDet?.partial_total ?? null,
      porFaltarDet?.partial_total ?? null, productividad?.partial_total ?? null],
    sin_inventario: produccion?.partial_total ?? null,
  };
}

test('D-9 · quien cuenta a ciegas ve los totales sin los artículos que cuenta y el aviso de total parcial; los demás, el total completo', async () => {
  const a = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: `D9-${sufijo}`, name: `Artículo D-9 ${sufijo} · SINTÉTICO`, unit: 'unidad'});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  const rec = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: ALMACEN_PRINCIPAL, reference: `PRUEBA D-9 ${sufijo}`,
    lines: [{sku_id: a.body.sku_id, new_lot: {code: `L-D9-${sufijo}`, expires_at: await fecha(365)}, quantity: '7'}]});
  assert.equal(rec.status, 201, JSON.stringify(rec.body));
  const lot = rec.body.lines[0].lot_id;
  articulo.code = a.body.sku_code;
  // Una reserva faltante del artículo (preparación en la base): cuenta en Reservas, el resumen e Inteligencia.
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO', quantity: '1', patient: `Paciente D-9 ${sufijo} · SINTÉTICO`});
  const w = (await owner.query(`SELECT w.id,(SELECT e.id FROM business_events e WHERE e.laboratory_id=w.laboratory_id AND e.order_id=w.order_id LIMIT 1) AS evento
    FROM works w WHERE w.laboratory_id=$1 AND w.order_id=$2 LIMIT 1`, [config.labId, orderId])).rows[0];
  reserva = randomUUID();
  await owner.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
    VALUES($1,$2,$3,$4,$5,$6,1,'unidad','faltante',$7)`, [config.labId, reserva, orderId, w.id, a.body.sku_id, ALMACEN_PRINCIPAL, w.evento]);
  // Punto de reorden por encima de la existencia: el artículo cuenta en reorden.
  const rp = await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: a.body.sku_id, warehouse_id: ALMACEN_PRINCIPAL, min_qty: '10', max_qty: '45', expected_revision: '0'});
  assert.ok([200, 201].includes(rp.status), JSON.stringify(rp.body));
  const completo = await totales(S.almacen);
  assert.ok(completo.parcial.every(x => x === false || x === null), 'sin conteo, nada es parcial');
  // Conteo ciego del lote. Lo abre Administración porque, además de contar, ve Inteligencia y Finanzas: así esas cifras también se
  // comparan (Almacén no las ve y quedarían fuera sin decirlo).
  const quien = S.admin;
  const previo = await ajuste('inventario.conteos', {conteo_ciego: true});
  let k;
  try {
    k = await http.post(quien, '/api/v1/inventario/conteos', {warehouse_id: ALMACEN_PRINCIPAL, scope: 'lote', lot_id: lot, notes: 'D-9 totales'});
    assert.equal(k.status, 201, JSON.stringify(k.body));
  } finally {await ajuste('inventario.conteos', previo);}
  let enviado = false;
  const enviar = async () => {
    // Cuenta lo que hay (7) y envía: el conteo deja de estar a ciegas para ella.
    let det = (await http.get(quien, `/api/v1/inventario/conteos/${k.body.count_id}`)).body;
    const cap = await http.post(quien, `/api/v1/inventario/conteos/${k.body.count_id}/lineas`, {expected_revision: det.revision, lines: [{line: 1, counted_qty: '7'}]});
    assert.equal(cap.status, 200, JSON.stringify(cap.body));
    det = (await http.get(quien, `/api/v1/inventario/conteos/${k.body.count_id}`)).body;
    const envio = await http.post(quien, `/api/v1/inventario/conteos/${k.body.count_id}/envio`, {expected_revision: det.revision});
    assert.equal(envio.status, 200, JSON.stringify(envio.body));
    enviado = true;
  };
  try {
    // Mismo momento, dos personas: quien cuenta y quien no. La diferencia es exactamente el artículo contado.
    const ciego = await totales(quien);
    const otro = await totales(S.coordinador);
    // Solo las cifras que ambas personas pueden consultar; las de Inventarios, siempre.
    const comunes = Object.keys(ciego).filter(x => !['parcial', 'sin_inventario'].includes(x) && ciego[x] !== null && otro[x] !== null);
    for (const x of ['posiciones', 'lotes', 'movimientos', 'disponibles', 'movimientos_reporte', 'reorden', 'puntos_resumen', 'valor_posiciones', 'valor_sin_costo',
      'reservas_faltantes', 'resumen_faltantes', 'finanzas_posiciones', 'finanzas_skus', 'inteligencia_lotes', 'inteligencia_faltantes', 'faltantes_hechos',
      'alerta_faltantes', 'almacen_skus']) {
      assert.ok(comunes.includes(x), `${x} se compara`);
    }
    const menos = Object.fromEntries(comunes.map(x => [x, otro[x] - ciego[x]]));
    assert.deepEqual(menos, Object.fromEntries(comunes.map(x => [x, 1])), JSON.stringify({ciego, otro}));
    assert.ok(ciego.parcial.every(x => x === true), 'quien cuenta recibe la marca de total parcial en cada lectura, también en Inteligencia y Finanzas');
    assert.ok(otro.parcial.every(x => x === false || x === null), 'los demás ven el total completo');
    assert.ok(ciego.sin_inventario === false || ciego.sin_inventario === null, 'sin cifras de Inventarios no hay aviso');
    // El aviso no dice cuántos ni cuáles: la respuesta solo trae la marca.
    assert.equal(typeof (await get(quien, '/api/v1/inventario/resumen?dias=1')).partial_total, 'boolean');
    // Un solo aviso (David, 2026-12-17): ninguna lectura manda cuántos artículos ni qué conteos se ocultan.
    for (const url of ['/api/v1/inventario/existencias', `/api/v1/inventario/saldos?fecha=${await fecha(0)}`, '/api/v1/inventario/reorden', '/api/v1/inventario/valor',
      '/api/v1/inventario/articulos', '/api/v1/inventario/kardex', '/api/v1/inventario/lotes?con_existencia=1']) {
      const r = await get(quien, url);
      assert.equal(r.partial_total, true, url);
      assert.equal(r.blind_count, undefined, url);
    }
    // Al enviar el conteo vuelve a ver el total completo.
    await enviar();
    const despues = await totales(quien), otroDespues = await totales(S.coordinador);
    for (const x of comunes) assert.equal(despues[x], otroDespues[x], x);
    assert.ok(despues.parcial.every(x => x === false), 'al enviar, total completo y sin aviso');
  } finally {if (!enviado) await enviar().catch(() => {});}
});
