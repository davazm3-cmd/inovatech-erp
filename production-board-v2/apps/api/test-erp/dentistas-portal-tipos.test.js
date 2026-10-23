import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config, USERS} from './helpers.js';

// AUD-39 (decisión de David del 2026-10-07): en la vista previa interna del portal de la clínica, «Tipos de trabajo» deja fuera
// las órdenes canceladas: sus trabajos, sus órdenes y su importe de lista, antes o en producción. Las no aprobadas siguen
// contando, como antes (la decisión solo habla de canceladas). Sobre PostgreSQL real con los comandos reales; órdenes nuevas con
// paciente «· SINTÉTICO». La visibilidad del portal de la clínica se cambia con el comando real y se restituye al terminar.
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'coordinador', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const mas = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const VARIANTE = 'Corona de zirconio · EJEMPLO';
const cancelar = async orderId => {
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Prueba AUD-39 · SINTÉTICO'}));
};
// Importe de lista congelado de los trabajos de la orden (lo que suma «Tipos de trabajo»).
const importeLista = async orderId => (await uno('SELECT coalesce(sum(line_amount),0)::numeric(14,2)::text AS s FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2',
  [lab, orderId])).s;

test('AUD-39: «Tipos de trabajo» del portal deja fuera las órdenes canceladas (antes y en producción); las no aprobadas siguen', async () => {
  // Una clínica de la semilla en la que Recepción captura (contexto de laboratorio), con su configuración del portal.
  const cli = await uno(`SELECT cu.id,cp.code FROM order_contexts oc JOIN customers cu ON cu.laboratory_id=oc.laboratory_id
    JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    JOIN customer_portal_settings ps ON (ps.laboratory_id,ps.customer_id)=(cu.laboratory_id,cu.id)
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cu.kind='clinic' ORDER BY cp.code LIMIT 1`, [lab, USERS.recepcion]);
  assert.ok(cli, 'la semilla tiene una clínica en la que captura Recepción');
  const categoria = (await uno(`SELECT i.category FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, VARIANTE])).category;
  const det = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`));
  const configurar = async (visibilidad, revision) => ok(await http.post(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}/portal/configuracion`, {expected_revision: revision,
    visibilidad, quien_crea: det.portal.quien_crea, quien_aprueba: det.portal.quien_aprueba, responsable_id: det.portal.responsable_id}));
  // «Tipos de trabajo» y «Estado de cuenta» visibles: con permiso de economía, cada categoría trae también su importe de lista.
  await configurar(['ordenes', 'estado_cuenta', 'tipos_trabajo'], det.portal.revision);
  try {
    const tipos = async () => {
      const p = ok(await http.get(S.direccion, `/api/v1/dentistas/clientes/${cli.id}/portal`));
      assert.equal(p.cuenta_visible, true, 'Dirección ve la economía del portal');
      const t = p.tipos.find(x => x.categoria === categoria) ?? {trabajos: 0, ordenes: 0, monto: '0.00'};
      return {trabajos: t.trabajos, ordenes: t.ordenes, monto: t.monto ?? '0.00'};
    };
    const base = await tipos();

    // Aprobada antes de producción: cuenta mientras está vigente; cancelada, sale (trabajos, órdenes e importe).
    const a = await capturarOrden(http, S.recepcion, {customerCode: cli.code, variant: VARIANTE, patient: 'Paciente AUD-39 aprobada · SINTÉTICO'});
    await aprobarOrden(http, S.coordinador, a.orderId);
    const importeA = await importeLista(a.orderId);
    assert.ok(Number(importeA) > 0, 'la aprobada congela su importe de lista');
    let x = await tipos();
    assert.deepEqual(x, {trabajos: base.trabajos + 1, ordenes: base.ordenes + 1, monto: await mas(base.monto, importeA)}, 'vigente: cuenta (control positivo)');
    // No aprobada: sigue contando como hoy (sin importe congelado todavía).
    const b = await capturarOrden(http, S.recepcion, {customerCode: cli.code, variant: VARIANTE, patient: 'Paciente AUD-39 sin aprobar · SINTÉTICO'});
    x = await tipos();
    assert.deepEqual(x, {trabajos: base.trabajos + 2, ordenes: base.ordenes + 2, monto: await mas(base.monto, importeA)}, 'la no aprobada sigue contando');
    // En producción: cuenta mientras está vigente.
    const c = await capturarOrden(http, S.recepcion, {customerCode: cli.code, variant: VARIANTE, patient: 'Paciente AUD-39 en producción · SINTÉTICO'});
    const ap = await aprobarOrden(http, S.coordinador, c.orderId, {incorporar: true});
    assert.ok(ap.units?.length > 0, 'entra a producción');
    const importeC = await importeLista(c.orderId);
    x = await tipos();
    assert.deepEqual(x, {trabajos: base.trabajos + 3, ordenes: base.ordenes + 3, monto: await mas(base.monto, importeA, importeC)});

    // Canceladas: salen de «Tipos de trabajo», con su importe; la cancelada en producción también.
    await cancelar(a.orderId);
    x = await tipos();
    assert.deepEqual(x, {trabajos: base.trabajos + 2, ordenes: base.ordenes + 2, monto: await mas(base.monto, importeC)}, 'la cancelada antes de producción sale');
    const can = await cancelar(c.orderId);
    assert.equal(can.units_cancelled.length, 1, 'se canceló en producción');
    x = await tipos();
    assert.deepEqual(x, {trabajos: base.trabajos + 1, ordenes: base.ordenes + 1, monto: base.monto}, 'la cancelada en producción también sale');
    await cancelar(b.orderId);
    assert.deepEqual(await tipos(), base, 'cancelada sin aprobar: sale; vuelve a lo de antes');
    // Sin «Tipos de trabajo» en la configuración, no sale del servidor (control negativo de visibilidad).
    const actual = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`)).portal;
    await configurar(['ordenes'], actual.revision);
    assert.equal(ok(await http.get(S.direccion, `/api/v1/dentistas/clientes/${cli.id}/portal`)).tipos, null);
  } finally {
    const actual = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`)).portal;
    await configurar(det.portal.visibilidad, actual.revision);
  }
});
