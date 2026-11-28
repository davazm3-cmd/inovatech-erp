import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS, pagosYCostos} from './helpers.js';
import {ambito} from '../src/ajustes/index.js';
import {alertas, saludDato} from '../src/dominio/inteligencia.js';
import {envioListo, rutaYCarga, envio, subirEvidencia} from './inteligencia-flujos.js';

// Inteligencia de Negocios, fase 2, sobre PostgreSQL real: Destajo (participaciones), Inventarios (valuación, reorden,
// compras), Logística (despachos, acuses, bultos, devoluciones) y Equipos (estado, fallas, mantenimiento, bloqueos).
// BI lee los hechos de Destajo y Logística y la API de Inventarios y Equipos; las pruebas comparan contra consultas
// independientes y contra la lectura del propio módulo dueño. Los datos se crean con las rutas reales de cada módulo.
let app, http;
const S = {};
const lab = config.labId, tz = config.laboratoryTimezone;
const q = async (sql, args = []) => (await owner.query(sql, args)).rows;
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const kpi = (lista, id) => lista.find(k => k.id === id);
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const L = '/api/v1/logistica';

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'recepcion', 'logistica', 'almacen', 'direccion']) S[u] = await sesion(u);
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});
const CON_PAGOS = ['direccion', 'almacen'];

async function usuarioCon(permisos) {
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, `Prueba BI f2 ${id.slice(0, 6)} · SINTÉTICO`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, id, p]);
  }
  return sesion(id);
}
const sumaTexto = async valores => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS t FROM unnest($1::text[]) x', [valores])).t;

// Flujos reales para preparar datos (rutas de cada módulo), compartidos con el recorrido de navegador.
const F = () => ({http, S, owner});
test('costos: valuación, rotación y consumo solo con inventario.costos; ventas y costos no se habilitan entre sí', async () => {
  const inv = ok(await http.get(S.direccion, '/api/v1/inteligencia/inventario?periodo=30d'));
  const valor = ok(await http.get(S.direccion, '/api/v1/inventario/valor'));
  assert.equal(kpi(inv.kpis, 'inventario.valor').valor, valor.totals.apto, 'el valor es el de la valuación de Inventarios');
  const rep = ok(await http.get(S.direccion, `/api/v1/inventario/reportes?dia_desde=${inv.periodo.desde}&dia_hasta=${inv.periodo.hasta}`));
  const consumo = await sumaTexto(rep.consumo_por_articulo.map(x => x.valor));
  const rot = (await uno('SELECT CASE WHEN $2::numeric>0 THEN round($1::numeric/$2::numeric*365/$3::int,2)::text END AS v', [consumo, rep.valor.apto, inv.periodo.dias])).v;
  assert.equal(kpi(inv.kpis, 'inventario.rotacion').valor, rot);
  assert.equal(kpi(inv.kpis, 'inventario.rotacion').estimado, true, 'la rotación se rotula como estimación');
  assert.equal(inv.valor.totales.apto, valor.totals.apto);
  const prod = ok(await http.get(S.direccion, '/api/v1/inteligencia/productividad?periodo=30d'));
  assert.equal(kpi(prod.kpis, 'productividad.consumo_material').valor, consumo, 'consumo del reporte de Inventarios');
  const conFiltro = ok(await http.get(S.direccion, '/api/v1/inteligencia/productividad?periodo=30d&linea=fija'));
  assert.equal(kpi(conFiltro.kpis, 'productividad.consumo_material').estado, 'sin_datos', 'Inventarios no desglosa el costo por línea: no se inventa');
  // Coordinación no tiene inventario.costos: el servidor no calcula ni entrega costos.
  const co = ok(await http.get(S.coordinador, '/api/v1/inteligencia/inventario?periodo=30d'));
  for (const id of ['inventario.valor', 'inventario.rotacion']) {
    assert.equal(kpi(co.kpis, id).estado, 'restringido', id);
    assert.equal(kpi(co.kpis, id).valor, null, id);
  }
  assert.equal(co.valor.estado, 'restringido');
  assert.equal(co.compras.estado, 'restringido', 'las OC exigen permiso de compras o de costos en Inventarios');
  assert.ok(co.consumo.items.length > 0 && co.consumo.items.every(x => x.valor === null), 'sin costo de consumo');
  assert.equal(kpi(ok(await http.get(S.coordinador, '/api/v1/inteligencia/productividad?periodo=30d')).kpis, 'productividad.consumo_material').estado, 'restringido');
  for (const id of ['inventario.valor', 'inventario.rotacion', 'productividad.consumo_material']) {
    assert.equal((await http.get(S.coordinador, `/api/v1/inteligencia/hechos?kpi=${id}`)).status, 403, id);
  }
  // Costos sin economía de ventas: ve la valuación, no la cobranza.
  const soloCostos = await usuarioCon(['inteligencia.leer', 'inventario.leer', 'inventario.costos']);
  assert.equal(kpi(ok(await http.get(soloCostos, '/api/v1/inteligencia/inventario?periodo=30d')).kpis, 'inventario.valor').valor, valor.totals.apto);
  assert.equal(kpi(ok(await http.get(soloCostos, '/api/v1/inteligencia/hoy')).kpis, 'hoy.cobranza_dia').estado, 'restringido');
  assert.equal((await http.get(soloCostos, '/api/v1/inteligencia/finanzas')).status, 403);
  // Economía de ventas sin costos: ve la cobranza, no la valuación.
  const soloVentas = await usuarioCon(['inteligencia.leer', 'inventario.leer', 'ordenes.economia']);
  assert.equal(kpi(ok(await http.get(soloVentas, '/api/v1/inteligencia/inventario?periodo=30d')).kpis, 'inventario.valor').estado, 'restringido');
  assert.equal(kpi(ok(await http.get(soloVentas, '/api/v1/inteligencia/hoy')).kpis, 'hoy.cobranza_dia').estado, 'ok');
  assert.equal((await http.get(soloVentas, '/api/v1/inteligencia/hechos?kpi=inventario.valor')).status, 403);
  // Sin lectura de Inventarios: lo que calcula Inventarios queda restringido (su API responde 403); BI no lo suple.
  const sinInv = await usuarioCon(['inteligencia.leer']);
  const si = ok(await http.get(sinInv, '/api/v1/inteligencia/inventario?periodo=30d'));
  assert.equal(kpi(si.kpis, 'inventario.skus_criticos').estado, 'restringido');
  assert.equal(kpi(si.kpis, 'inventario.oc_abiertas').estado, 'restringido');
  assert.equal(si.reorden.estado, 'restringido');
  assert.equal(si.proveedores.estado, 'restringido');
});

test('Destajo: participaciones y personas cuadran con consultas independientes; reparto 100 − Σ colaboradores; permisos por persona', async () => {
  // DEC-5: por persona lo ve quien tiene «Pagos y costos»; aquí el administrador se lo da a Coordinación solo para esta prueba.
  await pagosYCostos(http, S.admin, ['coordinador']);
  const b = ok(await http.get(S.coordinador, '/api/v1/inteligencia/productividad?periodo=90d'));
  const desde = b.periodo.desde;
  const VIG = `WITH v AS (SELECT p.id,p.unit_id,v.responsible_staff_id,v.collaborators FROM piecework_participations p
      JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision)
      WHERE p.laboratory_id=$1 AND NOT v.voided AND p.work_at>=($2::date::timestamp AT TIME ZONE $3))`;
  const x = await uno(`${VIG} SELECT count(*)::text AS n FROM v`, [lab, desde, tz]);
  assert.equal(kpi(b.kpis, 'productividad.participaciones').valor, x.n);
  const pe = await uno(`${VIG} SELECT count(DISTINCT s)::text AS n FROM (SELECT responsible_staff_id AS s FROM v
    UNION SELECT (c->>'staff_id')::uuid FROM v,jsonb_array_elements(v.collaborators) c) t`, [lab, desde, tz]);
  assert.equal(kpi(b.kpis, 'productividad.personas_activas').valor, pe.n);
  // Reparto por persona calculado aparte (otra formulación: suma de porcentajes por fila expandida).
  const reparto = await q(`${VIG} SELECT s AS staff_id,round(sum(pct)/100,2)::text AS eq,count(*)::int AS n,count(DISTINCT unit_id)::int AS ups FROM (
      SELECT v.responsible_staff_id AS s,v.unit_id,100-coalesce((SELECT sum((c->>'percent')::numeric) FROM jsonb_array_elements(v.collaborators) c),0) AS pct FROM v
      UNION ALL SELECT (c->>'staff_id')::uuid,v.unit_id,(c->>'percent')::numeric FROM v,jsonb_array_elements(v.collaborators) c) t GROUP BY s`, [lab, desde, tz]);
  assert.equal(b.por_persona.estado, 'ok');
  assert.equal(b.por_persona.items.length, reparto.length);
  for (const r of reparto) {
    const p = b.por_persona.items.find(i => i.staff_id === r.staff_id);
    assert.ok(p, `persona ${r.staff_id}`);
    assert.equal(p.pasos_equivalentes, r.eq, `pasos equivalentes ${p.codigo}`);
    assert.equal(p.participaciones, r.n);
    assert.equal(p.ups, r.ups);
  }
  // La semilla de Destajo corrige una participación reciente con un colaborador al 30 %: aparece como colaborador.
  const colab = await uno(`${VIG} SELECT count(*)::int AS n FROM v WHERE jsonb_array_length(v.collaborators)>0`, [lab, desde, tz]);
  if (colab.n) assert.ok(b.por_persona.items.some(p => p.como_colaborador > 0));
  // Detalle de hechos: una fila por participación vigente.
  const h = ok(await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=productividad.participaciones&periodo=90d'));
  assert.equal(String(h.filas.length), x.n);
  assert.ok(h.filas.length > 0 && h.filas.every(f => f.responsable !== 'Restringido'));
  const hp = ok(await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=productividad.personas_activas&periodo=90d'));
  assert.equal(String(hp.filas.length), pe.n);
  // Filtros de persona y especialidad (sobre la tabla por persona) y validación.
  const p0 = b.por_persona.items[0];
  const f1 = ok(await http.get(S.coordinador, `/api/v1/inteligencia/productividad?periodo=90d&empleado=${encodeURIComponent(p0.codigo)}`));
  assert.deepEqual(f1.por_persona.items.map(i => i.codigo), [p0.codigo]);
  assert.equal((await http.get(S.coordinador, '/api/v1/inteligencia/productividad?periodo=90d&empleado=NO-EXISTE')).status, 400);
  assert.equal((await http.get(S.coordinador, '/api/v1/inteligencia/productividad?periodo=90d&especialidad=magia')).status, 400);
  const esp = b.por_persona.opciones.especialidades[0];
  if (esp) {
    const f2 = ok(await http.get(S.coordinador, `/api/v1/inteligencia/productividad?periodo=90d&especialidad=${esp}`));
    assert.ok(f2.por_persona.items.length > 0 && f2.por_persona.items.every(i => i.especialidades.includes(esp)));
  }
  // Sin permiso de Destajo ni de Nómina: agregados sí, personas no (ni nombres en el detalle).
  const sinPersonas = await usuarioCon(['inteligencia.leer']);
  const sp = ok(await http.get(sinPersonas, '/api/v1/inteligencia/productividad?periodo=90d'));
  assert.equal(sp.por_persona.estado, 'restringido');
  assert.equal(sp.por_persona.items, undefined);
  assert.equal(kpi(sp.kpis, 'productividad.participaciones').valor, x.n, 'el conteo agregado no identifica personas');
  assert.equal((await http.get(sinPersonas, '/api/v1/inteligencia/hechos?kpi=productividad.personas_activas&periodo=90d')).status, 403);
  const hs = ok(await http.get(sinPersonas, '/api/v1/inteligencia/hechos?kpi=productividad.participaciones&periodo=90d'));
  assert.ok(hs.filas.length > 0 && hs.filas.every(f => f.responsable === 'Restringido'));
  // Por estación: consumos registrados en Inventarios con su estación (los corregidos por completo ya no son consumo, D15),
  // y equipos de Equipos.
  const cons = await q(`SELECT s.code,count(*)::int AS n FROM inventory_consumptions_net ic JOIN stations s ON (s.laboratory_id,s.id)=(ic.laboratory_id,ic.station_id)
    WHERE ic.laboratory_id=$1 AND ic.quantity>0 AND ic.created_at>=($2::date::timestamp AT TIME ZONE $3) GROUP BY s.code`, [lab, desde, tz]);
  for (const cRow of cons) assert.equal(b.por_estacion.find(e => e.estacion === cRow.code)?.consumos, cRow.n, `consumos en ${cRow.code}`);
  const eq = ok(await http.get(S.coordinador, '/api/v1/equipos')).items.filter(i => i.status !== 'retirado' && i.station_code);
  for (const e of b.por_estacion) {
    const mios = eq.filter(i => i.station_code === e.estacion);
    assert.deepEqual(e.equipos, {operativos: mios.length, disponibles: mios.filter(i => i.status === 'disponible').length}, `equipos en ${e.estacion}`);
  }
  await pagosYCostos(http, S.admin, ['coordinador'], false);
});

test('Inventarios: reorden y compras con el cálculo de Inventarios; la alerta, su detalle y los hechos cuadran', async () => {
  const sku = await uno(`SELECT s.id,s.code,rp.warehouse_id,rp.min_qty::text AS min,rp.max_qty::text AS max,rp.revision::text AS rev FROM skus s
    JOIN inventory_reorder_points rp ON (rp.laboratory_id,rp.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.code='SKU-COLORANTE'`, [lab]);
  // Almacén sube el mínimo con la ruta de Inventarios: el punto pasa a crítico o reorden según SU cálculo.
  const cambio = ok(await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: sku.id, warehouse_id: sku.warehouse_id, min_qty: '1000', max_qty: '2000',
    expected_revision: sku.rev}));
  try {
    const ro = ok(await http.get(S.coordinador, '/api/v1/inventario/reorden'));
    const enAlerta = ro.items.filter(i => i.status === 'critico' || i.status === 'reorden');
    assert.ok(enAlerta.some(i => i.sku_id === sku.id));
    const inv = ok(await http.get(S.coordinador, '/api/v1/inteligencia/inventario?periodo=30d'));
    assert.equal(kpi(inv.kpis, 'inventario.skus_criticos').valor, String(enAlerta.length));
    assert.deepEqual(inv.reorden.items.map(i => `${i.sku}@${i.almacen}`).sort(), enAlerta.map(i => `${i.sku_code}@${i.warehouse_name}`).sort());
    assert.deepEqual(inv.reorden.conteos, ro.counts);
    const h = ok(await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=inventario.skus_criticos'));
    assert.equal(String(h.filas.length), kpi(inv.kpis, 'inventario.skus_criticos').valor);
    // Alerta ejecutiva con la severidad configurada y detalle con las mismas filas.
    const cfg = (await uno("SELECT v.payload FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope='inteligencia.alertas'", [lab])).payload;
    const hoy = ok(await http.get(S.coordinador, '/api/v1/inteligencia/hoy'));
    const al = hoy.alertas.items.find(a => a.id === 'skus_reorden');
    assert.ok(al, 'alerta de reorden');
    assert.equal(al.conteo, enAlerta.length);
    assert.equal(al.severidad, cfg.reglas.skus_reorden.severidad);
    const det = ok(await http.get(S.coordinador, '/api/v1/inteligencia/alertas/skus_reorden'));
    assert.equal(det.items.length, enAlerta.length);
    assert.ok(det.items.some(i => i.sku === sku.code && ['critico', 'reorden'].includes(i.estado)));
  } finally {
    ok(await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: sku.id, warehouse_id: sku.warehouse_id, min_qty: sku.min, max_qty: sku.max, expected_revision: cambio.revision}));
  }
  // OC abiertas: suma de las abiertas por proveedor (definición de Inventarios); con compras/costos, las mismas OC.
  const pv = ok(await http.get(S.coordinador, '/api/v1/inventario/proveedores'));
  const inv = ok(await http.get(S.direccion, '/api/v1/inteligencia/inventario?periodo=30d'));
  assert.equal(kpi(inv.kpis, 'inventario.oc_abiertas').valor, String(pv.items.reduce((a, x) => a + x.open_orders, 0)));
  const oc = ok(await http.get(S.direccion, '/api/v1/inventario/compras/ordenes'));
  assert.deepEqual(inv.compras.items.map(o => o.folio).sort(), oc.items.filter(o => ['borrador', 'enviada', 'parcial'].includes(o.status)).map(o => o.folio).sort());
  const hoc = ok(await http.get(S.direccion, '/api/v1/inteligencia/hechos?kpi=inventario.oc_abiertas'));
  assert.equal(String(hoc.filas.reduce((a, x) => a + x.oc_abiertas, 0)), kpi(inv.kpis, 'inventario.oc_abiertas').valor);
  // El valor por estado: los estados aptos suman el indicador.
  const hv = ok(await http.get(S.direccion, '/api/v1/inteligencia/hechos?kpi=inventario.valor'));
  assert.equal(await sumaTexto(hv.filas.filter(f => f.apto === 'Sí').map(f => f.valor)), kpi(inv.kpis, 'inventario.valor').valor);
});

test('Logística: despacho, bultos en tránsito, acuse dentro de la ventana y devolución con el flujo real', async () => {
  const a = await envioListo(F()), b = await envioListo(F());
  const routeId = await rutaYCarga(F(), [a.shipmentId, b.shipmentId]);
  // Cargados: bultos en ruta y acuses abiertos, iguales a Logística y a la base.
  let lg = ok(await http.get(S.coordinador, '/api/v1/inteligencia/logistica?periodo=30d'));
  const enRuta = await uno("SELECT count(*)::text AS n FROM logistics_packages WHERE laboratory_id=$1 AND status='en_ruta'", [lab]);
  assert.equal(kpi(lg.kpis, 'hoy.bultos_transito').valor, enRuta.n);
  assert.ok(Number(enRuta.n) >= 2);
  assert.equal(kpi(ok(await http.get(S.coordinador, '/api/v1/inteligencia/hoy')).kpis, 'hoy.bultos_transito').valor, enRuta.n);
  assert.ok(lg.bultos_en_ruta.length >= 2);
  // Entrega de A con evidencia (la exige Logística) y receptor del cliente.
  await subirEvidencia(F(), a.shipmentId);
  ok(await http.post(S.logistica, `${L}/envios/${a.shipmentId}/entrega`, {expected_revision: (await envio(F(), a.shipmentId)).revision, received_by: 'Recepción de la clínica (prueba BI)'}));
  // Devolución de B.
  ok(await http.post(S.logistica, `${L}/envios/${b.shipmentId}/devolucion`, {expected_revision: (await envio(F(), b.shipmentId)).revision, motivo: 'Clínica cerrada (prueba BI)'}));
  lg = ok(await http.get(S.coordinador, '/api/v1/inteligencia/logistica?periodo=30d'));
  const w = lg.periodo;
  const x = await uno(`SELECT (SELECT count(*) FROM logistics_dispatches WHERE laboratory_id=$1 AND loaded_at>=($2::date::timestamp AT TIME ZONE $3))::text AS despachos,
      (SELECT count(*) FROM logistics_dispatches WHERE laboratory_id=$1 AND closed_at IS NULL)::text AS abiertos,
      (SELECT coalesce(sum(returned_count),0) FROM logistics_dispatches WHERE laboratory_id=$1 AND returned_at>=($2::date::timestamp AT TIME ZONE $3))::text AS devueltos,
      (SELECT count(*) FROM order_deliveries WHERE laboratory_id=$1 AND delivered_at>=($2::date::timestamp AT TIME ZONE $3))::int AS entregas,
      (SELECT count(*) FROM order_deliveries od WHERE od.laboratory_id=$1 AND od.delivered_at>=($2::date::timestamp AT TIME ZONE $3)
        AND EXISTS(SELECT 1 FROM logistics_dispatch_deliveries l WHERE l.laboratory_id=od.laboratory_id AND l.delivery_id=od.id))::int AS con_acuse,
      (SELECT count(*) FROM logistics_packages WHERE laboratory_id=$1 AND status='en_ruta')::text AS en_ruta`, [lab, w.desde, tz]);
  assert.equal(kpi(lg.kpis, 'logistica.despachos').valor, x.despachos);
  assert.equal(kpi(lg.kpis, 'logistica.acuses_abiertos').valor, x.abiertos);
  assert.equal(kpi(lg.kpis, 'logistica.devoluciones').valor, x.devueltos);
  assert.ok(Number(x.devueltos) >= 1);
  assert.equal(kpi(lg.kpis, 'hoy.bultos_transito').valor, x.en_ruta);
  const pctAcuse = (await uno('SELECT round(100.0*$1::int/$2::int,1)::text AS v', [x.con_acuse, x.entregas])).v;
  assert.equal(kpi(lg.kpis, 'logistica.entregas_con_acuse').valor, pctAcuse);
  // La ventana de A cubre todo el día: el despacho entregado cuenta «dentro» (comparación propia contra la base).
  const ven = await uno(`SELECT count(*) FILTER (WHERE (d.delivered_at AT TIME ZONE $3)::date=s.window_date AND (d.delivered_at AT TIME ZONE $3)::time BETWEEN s.window_start AND s.window_end)::int AS dentro,
      count(*) FILTER (WHERE s.window_date IS NOT NULL)::int AS con_ventana FROM logistics_dispatches d JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(d.laboratory_id,d.shipment_id)
      WHERE d.laboratory_id=$1 AND d.delivered_count>0 AND d.delivered_at>=($2::date::timestamp AT TIME ZONE $3)`, [lab, w.desde, tz]);
  assert.equal(kpi(lg.kpis, 'logistica.entregas_en_ventana').valor, (await uno('SELECT round(100.0*$1::int/$2::int,1)::text AS v', [ven.dentro, ven.con_ventana])).v);
  // Coherencia con la lectura del propio módulo Logística.
  assert.equal(String(ok(await http.get(S.logistica, `${L}/resumen`)).acuses_abiertos), x.abiertos);
  // Ruta del periodo con sus despachos.
  const codigoRuta = (await uno('SELECT code FROM logistics_routes WHERE laboratory_id=$1 AND id=$2', [lab, routeId])).code;
  const ruta = lg.rutas.find(r => r.code === codigoRuta);
  assert.deepEqual({despachos: ruta.despachos, bultos: ruta.bultos, entregados: ruta.entregados, devueltos: ruta.devueltos}, {despachos: 2, bultos: 2, entregados: 1, devueltos: 1});
  // Hechos: filas = indicador.
  assert.equal(String(ok(await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=logistica.despachos&periodo=30d')).filas.length), x.despachos);
  assert.equal(String(ok(await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=logistica.acuses_abiertos')).filas.length), x.abiertos);
  assert.equal(String(ok(await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=hoy.bultos_transito')).filas.length), x.en_ruta);
  const hd = ok(await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=logistica.devoluciones&periodo=30d'));
  assert.equal(String(hd.filas.reduce((s, f) => s + f.devueltos, 0)), x.devueltos);
  assert.ok(hd.filas.some(f => f.motivo_devolucion === 'Clínica cerrada (prueba BI)'));
});

test('Equipos: indicadores, alertas y detalle iguales a lo que calcula Equipos; sin equipos.leer, restringido', async () => {
  const res = ok(await http.get(S.coordinador, '/api/v1/equipos/resumen'));
  const lg = ok(await http.get(S.coordinador, '/api/v1/inteligencia/logistica?periodo=30d'));
  const ek = id => kpi(lg.equipos.kpis, id);
  assert.equal(ek('equipos.fuera_de_operacion').valor, String(res.en_mantenimiento + res.con_falla + res.bloqueados));
  assert.equal(ek('equipos.fallas_abiertas').valor, String(res.fallas_abiertas));
  assert.equal(ek('equipos.mantenimientos_vencidos').valor, String(res.mttos_vencidos));
  assert.equal(ek('equipos.bloqueos_vigentes').valor, String(res.bloqueos_vigentes));
  assert.equal(ek('equipos.disponibilidad').valor, (await uno('SELECT round(100.0*$1::int/$2::int,1)::text AS v', [res.disponibilidad.disponibles, res.disponibilidad.operativos])).v);
  for (const id of ['equipos.fuera_de_operacion', 'equipos.fallas_abiertas', 'equipos.mantenimientos_vencidos', 'equipos.bloqueos_vigentes']) {
    assert.equal(String(ok(await http.get(S.coordinador, `/api/v1/inteligencia/hechos?kpi=${id}`)).filas.length), ek(id).valor, id);
  }
  // Alertas de Hoy: clasificación de las alertas de Equipos por su origen (sin recalcularlas).
  const al = ok(await http.get(S.coordinador, '/api/v1/equipos/alertas')).items;
  const fallas = al.filter(a => a.origin === 'falla' || a.origin === 'bloqueo');
  const mttos = al.filter(a => (a.origin === 'calendario' && a.kind === 'vencido') || (a.origin === 'uso' && a.kind === 'umbral'));
  const hoy = ok(await http.get(S.coordinador, '/api/v1/inteligencia/hoy'));
  assert.equal(hoy.alertas.items.find(a => a.id === 'equipos_falla')?.conteo ?? 0, fallas.length);
  assert.equal(hoy.alertas.items.find(a => a.id === 'mantenimiento_vencido')?.conteo ?? 0, mttos.length);
  assert.ok(fallas.length > 0, 'la semilla de Equipos trae fallas abiertas');
  const det = ok(await http.get(S.coordinador, '/api/v1/inteligencia/alertas/equipos_falla'));
  assert.deepEqual(det.items.map(i => `${i.equipo}:${i.tipo_alerta}`).sort(), fallas.map(a => `${a.equipment_code}:${a.kind}`).sort());
  // Sin equipos.leer: Equipos responde 403 y BI lo informa; no estima nada.
  const sinEq = await usuarioCon(['inteligencia.leer']);
  const lg2 = ok(await http.get(sinEq, '/api/v1/inteligencia/logistica?periodo=30d'));
  assert.ok(lg2.equipos.kpis.length > 0 && lg2.equipos.kpis.every(k => k.estado === 'restringido' && k.valor === null));
  assert.equal(lg2.equipos.lista.estado, 'restringido');
  const hoy2 = ok(await http.get(sinEq, '/api/v1/inteligencia/hoy'));
  assert.ok(hoy2.alertas.no_disponibles.some(x => x.id === 'equipos_falla' && x.estado === 'restringido'));
  assert.ok(!hoy2.alertas.items.some(a => a.id === 'equipos_falla'));
  assert.equal((await http.get(sinEq, '/api/v1/inteligencia/alertas/equipos_falla')).status, 403);
  assert.equal((await http.get(sinEq, '/api/v1/inteligencia/hechos?kpi=equipos.bloqueos_vigentes')).status, 403);
});

test('alertas de la fase 2: reglas opcionales, «sin configurar» sin evaluar, esquema y cambio por Configuración', async () => {
  const esquema = ambito('inteligencia.alertas').esquema;
  const cur = await uno("SELECT s.revision::text AS revision,v.payload,v.reason FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope='inteligencia.alertas'", [lab]);
  assert.ok(esquema.safeParse(cur.payload).success);
  for (const id of ['equipos_falla', 'mantenimiento_vencido', 'skus_reorden', 'material_por_faltar', 'ordenes_por_vencer', 'ordenes_revision_vieja']) assert.ok(cur.payload.reglas[id], `la semilla 096 configuró ${id}`);
  const {equipos_falla, mantenimiento_vencido, skus_reorden, material_por_faltar, ordenes_por_vencer, ordenes_revision_vieja, ...fase1} = cur.payload.reglas;
  assert.ok(esquema.safeParse({...cur.payload, reglas: fase1}).success, 'una versión de la fase 1 sigue siendo válida');
  assert.ok(!esquema.safeParse({...cur.payload, reglas: {...cur.payload.reglas, otra: {activa: true, severidad: 'info'}}}).success);
  assert.ok(!esquema.safeParse({...cur.payload, reglas: {...cur.payload.reglas, skus_reorden: {activa: true, severidad: 'urgente'}}}).success);
  // Configuración de la fase 1 (sin reglas nuevas): las reglas se informan «sin configurar» y no se evalúan.
  const inactivas = Object.fromEntries(Object.entries(fase1).map(([k, v]) => [k, {...v, activa: false}]));
  const r = await alertas(null, {alertasCfg: {...cur.payload, reglas: inactivas}});
  assert.deepEqual(r.sin_configurar.map(x => x.id).sort(), ['equipos_falla', 'mantenimiento_vencido', 'material_por_faltar', 'ordenes_por_vencer', 'ordenes_revision_vieja', 'skus_reorden']);
  assert.deepEqual(r.items, []);
  // Cambio real por la ruta genérica de Configuración: desactivar la regla de equipos la quita de Hoy; se restituye.
  const w = ok(await http.post(S.admin, '/api/v1/configuracion/ajustes/inteligencia.alertas', {expected_revision: cur.revision,
    payload: {...cur.payload, reglas: {...cur.payload.reglas, equipos_falla: {activa: false, severidad: 'critica'}}}, reason: 'Prueba BI fase 2 (desactivar)'}));
  try {
    const hoy = ok(await http.get(S.coordinador, '/api/v1/inteligencia/hoy'));
    assert.ok(!hoy.alertas.items.some(a => a.id === 'equipos_falla'));
    assert.ok(!hoy.alertas.sin_configurar.some(x => x.id === 'equipos_falla'), 'configurada pero inactiva ≠ sin configurar');
  } finally {
    ok(await http.post(S.admin, '/api/v1/configuracion/ajustes/inteligencia.alertas', {expected_revision: w.revision, payload: cur.payload, reason: 'Prueba BI fase 2 (restituir)'}));
  }
  assert.ok(ok(await http.get(S.coordinador, '/api/v1/inteligencia/hoy')).alertas.items.some(a => a.id === 'equipos_falla'));
});

test('salud del dato: las fuentes nuevas aportan coberturas y brechas, y la conciliación Logística ↔ Producción detecta contradicciones', async () => {
  const s = ok(await http.get(S.coordinador, '/api/v1/inteligencia/salud'));
  for (const f of ['destajo', 'inventario_ext', 'logistica', 'equipos']) assert.equal(s.fuentes[f].conectada, true, f);
  // Finanzas fase 2 (CxP, costo directo y margen) ya entrega hechos: ninguna fuente queda pendiente.
  for (const f of ['cxp', 'finanzas_f2']) assert.equal(s.fuentes[f].conectada, true, f);
  const cb = id => s.coberturas.find(x => x.id === id);
  const dp = await uno(`SELECT count(*) FILTER (WHERE EXISTS(SELECT 1 FROM piecework_participations pp WHERE pp.laboratory_id=e.laboratory_id AND pp.source_event_id=e.id))::int AS num,
    count(*)::int AS den FROM production_unit_events e WHERE e.laboratory_id=$1 AND e.type='salida'`, [lab]);
  assert.deepEqual({num: cb('destajo_participacion').num, den: cb('destajo_participacion').den}, dp);
  const dt = await uno(`SELECT count(*) FILTER (WHERE v.work_minutes IS NOT NULL)::int AS num,count(*)::int AS den FROM piecework_participations p
    JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision) WHERE p.laboratory_id=$1 AND NOT v.voided`, [lab]);
  assert.deepEqual({num: cb('destajo_tiempo').num, den: cb('destajo_tiempo').den}, dt);
  assert.equal(s.brechas.find(x => x.id === 'participaciones_sin_tiempo').conteo, dt.den - dt.num);
  const eq = ok(await http.get(S.coordinador, '/api/v1/equipos')).items.filter(i => i.status !== 'retirado');
  assert.deepEqual({num: cb('equipos_estacion').num, den: cb('equipos_estacion').den}, {num: eq.filter(i => i.station_id).length, den: eq.length});
  assert.equal(s.conflictos.find(x => x.id === 'envio_entregado_up_pendiente').conteo, 0);
  // Contradicción forzada con el propietario dentro de una transacción que se revierte: envío entregado con una UP que
  // no figura como entregada. La regla de BI la detecta (dominio directo, misma consulta que la ruta).
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const u = (await c.query(`SELECT pu.id,o.customer_id FROM production_units pu JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
      WHERE pu.laboratory_id=$1 AND pu.status<>'entregada' AND o.customer_id IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM logistics_shipment_units su WHERE su.laboratory_id=pu.laboratory_id AND su.unit_id=pu.id AND su.removed_at IS NULL) LIMIT 1`, [lab])).rows[0];
    const sh = randomUUID(), pk = randomUUID();
    await c.query(`INSERT INTO logistics_shipments(laboratory_id,id,code,customer_id,destination_name,status,delivered_at,created_by)
      VALUES($1,$2,'CONS-PRUEBA',$3,'Destino de prueba BI · SINTÉTICO','entregada',now(),$4)`, [lab, sh, u.customer_id, USERS.logistica]);
    await c.query(`INSERT INTO logistics_packages(laboratory_id,id,code,shipment_id,recipe_revision,checklist,created_by) VALUES($1,$2,'BULT-PRUEBA',$3,1,'[]',$4)`,
      [lab, pk, sh, USERS.logistica]);
    await c.query('INSERT INTO logistics_shipment_units(laboratory_id,id,shipment_id,unit_id,package_id,added_by) VALUES($1,$2,$3,$4,$5,$6)',
      [lab, randomUUID(), sh, u.id, pk, USERS.logistica]);
    const sd = await saludDato(c, {lab, tz, economia: true, costos: true, personas: true, tablero: null, leer: null});
    const conf = sd.conflictos.find(x => x.id === 'envio_entregado_up_pendiente');
    assert.equal(conf.conteo, 1);
    assert.equal(conf.ejemplos.length, 1);
    // Sin lector de Equipos (fuera de una petición) la cobertura de equipos queda sin datos, no en cero.
    assert.equal(sd.coberturas.find(x => x.id === 'equipos_estacion').estado, 'sin_datos');
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
});
