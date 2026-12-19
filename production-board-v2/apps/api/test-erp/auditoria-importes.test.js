import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS, pagosYCostos, sesionAdminSinCostos, cerrarAdminSinCostos} from './helpers.js';
import {proyectarBitacora} from '../src/modulos/configuracion.js';

// AUD-03 (David, 2026-10-06) · H-07 (SEG-01, REQ-11): la bitácora de Configuración › Auditoría muestra cada importe solo a
// quien ya lo ve en su módulo. Montos de nómina y destajo con «Pagos y costos» (nomina.leer); costos con el permiso de costos
// (inventario.costos); quién, qué y cuándo siguen visibles con auditoria.leer. AUD-40 (2026-10-07): los precios de compra
// (cotizaciones y OC) también con el permiso de cuentas por pagar, que Administración tiene de fábrica.
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'lectura', 'coordinador', 'finanzas']) S[u] = await sesion(u);
  // Administración de fábrica trae «Pagos y costos» desde el 2026-12-18 (David); sin ellos, un rol propio con el resto de sus permisos.
  S.adminSC = await sesionAdminSinCostos();
});
after(async () => {await cerrarAdminSinCostos(); await app.close(); await owner.end();});

// Todas las claves de un valor JSON, en cualquier nivel.
function claves(v, out = new Set()) {
  if (Array.isArray(v)) v.forEach(x => claves(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {out.add(k); claves(x, out);}
  return out;
}
// Recorre TODAS las páginas de la auditoría (sin filtros) con la sesión indicada.
async function todasLasPaginas(s) {
  const items = [];
  let cursor = null;
  for (let i = 0; i < 500; i++) {
    const r = await http.get(s, `/api/v1/configuracion/auditoria?limit=100${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    items.push(...r.body.items);
    cursor = r.body.next_cursor;
    if (!cursor) return items;
  }
  throw new Error('demasiadas páginas');
}
const COSTO = /(^|_)(cost|costs|costo|costos)(_|$)/;

// Precios de compra (AUD-40): las entradas de solicitudes y OC de Inventarios.
const precioCompra = e => e.module === 'inventarios' && ['solicitud_compra', 'orden_compra'].includes(e.entity);

test('AUD-03 · sin «Pagos y costos», quien lee la auditoría y un rol con los permisos de Administración no reciben montos de nómina ni costos en ninguna página (Administración, por cuentas por pagar, sí los precios de compra, AUD-40); con el rol, todo', async () => {
  // Entradas con las formas exactas que escriben hoy los módulos (destajo.js, maestros.js, abastecimiento.js, finanzas.js).
  const marca = randomUUID().slice(0, 8);
  const entradas = [
    ['nomina', 'periodo_nomina', 'ajuste_registrado', {code: `NOM-${marca}`, staff_id: randomUUID(), monto: '4321.09', motivo: 'Prueba AUD-03'}],
    ['nomina', 'periodo_nomina', 'periodo_calculado', {code: `NOM-${marca}`, run: '1', participations: '3', incidents: '0', total: '9876.54'}],
    ['nomina', 'periodo_nomina', 'pagos_registrados', {code: `NOM-${marca}`, pagos: 'PAG-1', metodo: 'transferencia', pagado: '9876.54'}],
    ['inventarios', 'articulo', 'articulo_creado', {code: `ART-${marca}`, unit: 'pieza', reference_cost: '123.45'}],
    ['inventarios', 'articulo', 'articulo_editado', {code: `ART-${marca}`, revision: '2', reference_cost_before: '123.45', reference_cost: '150.00'}],
    ['inventarios', 'solicitud_compra', 'cotizacion_registrada', {folio: `SC-${marca}`, supplier_id: randomUUID(), unit_cost: '77.10'}],
    ['inventarios', 'orden_compra', 'orden_compra_creada', {folio: `OC-${marca}`, lines: [{line: '1', unit_cost: '10.00', quantity: '2'}]}],
    ['finanzas', 'pago', 'pago_registrado', {folio: `PAG-${marca}`, customer_id: randomUUID(), amount: '500.00', method: 'efectivo', applied: '500.00'}],
  ];
  const ids = [];
  for (const [module, entity, action, data] of entradas) {
    const id = randomUUID();
    ids.push(id);
    await owner.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,module,entity,entity_id,action,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [lab, id, USERS.recepcion, module, entity, randomUUID(), action, data]);
  }
  // Coordinación no lee la auditoría (sin auditoria.leer).
  assert.equal((await http.get(S.coordinador, '/api/v1/configuracion/auditoria')).status, 403);

  for (const quien of ['lectura', 'adminSC']) {
    // AUD-40: con los permisos de Administración llega el de cuentas por pagar: ve los precios de compra.
    const cxp = quien === 'adminSC';
    const items = await todasLasPaginas(S[quien]);
    for (const e of items) {
      const k = claves(e.data);
      if (['nomina', 'destajo'].includes(e.module)) {
        for (const prohibida of ['monto', 'total', 'pagado']) assert.ok(!k.has(prohibida), `${quien} recibe ${prohibida} en ${e.module}/${e.action}`);
      }
      if (cxp && precioCompra(e)) continue;
      const costos = [...k].filter(x => COSTO.test(x) && x !== 'without_cost');
      assert.deepEqual(costos, [], `${quien} recibe costos en ${e.module}/${e.action}`);
    }
    const propias = new Map(items.filter(e => ids.includes(e.id)).map(e => [e.action, e]));
    assert.equal(propias.size, entradas.length, 'las entradas nuevas siguen visibles (quién, qué y cuándo)');
    const ajuste = propias.get('ajuste_registrado');
    assert.equal(ajuste.actor_id, USERS.recepcion);
    assert.equal(ajuste.data.motivo, 'Prueba AUD-03');
    assert.match(ajuste.data.importes_ocultos, /^monto: requiere «Pagos y costos»$/);
    assert.match(propias.get('articulo_editado').data.importes_ocultos, /reference_cost, reference_cost_before: requiere «Pagos y costos»/);
    if (cxp) {
      assert.equal(propias.get('cotizacion_registrada').data.unit_cost, '77.10');
      assert.deepEqual(propias.get('orden_compra_creada').data.lines, [{line: '1', unit_cost: '10.00', quantity: '2'}]);
      assert.equal(propias.get('orden_compra_creada').data.importes_ocultos, undefined);
    } else {
      assert.deepEqual(propias.get('orden_compra_creada').data.lines, [{line: '1', quantity: '2'}], 'también en listas anidadas');
      assert.match(propias.get('cotizacion_registrada').data.importes_ocultos, /^unit_cost: requiere «Pagos y costos» o el permiso de cuentas por pagar$/);
    }
    // Dirección y Administración ven Finanzas (finanzas.leer): el importe del pago sigue visible para ellas.
    assert.equal(propias.get('pago_registrado').data.amount, '500.00');
    assert.equal(propias.get('pago_registrado').data.importes_ocultos, undefined);
  }

  // Con «Pagos y costos» sí los recibe, y Administración de fábrica también (David, 2026-12-18); Finanzas sin auditoria.leer
  // sigue sin leer la auditoría.
  assert.equal((await http.get(S.finanzas, '/api/v1/configuracion/auditoria')).status, 403);
  await pagosYCostos(http, S.admin, ['lectura']);
  try {
    for (const quien of ['lectura', 'admin']) {
    const items = await todasLasPaginas(S[quien]);
    const propias = new Map(items.filter(e => ids.includes(e.id)).map(e => [e.action, e]));
    assert.equal(propias.get('ajuste_registrado').data.monto, '4321.09');
    assert.equal(propias.get('periodo_calculado').data.total, '9876.54');
    assert.equal(propias.get('articulo_creado').data.reference_cost, '123.45');
    assert.equal(propias.get('cotizacion_registrada').data.unit_cost, '77.10');
    assert.deepEqual(propias.get('orden_compra_creada').data.lines, [{line: '1', unit_cost: '10.00', quantity: '2'}]);
    for (const e of propias.values()) assert.equal(e.data.importes_ocultos, undefined, `${quien} ${e.action}`);
    }
  } finally {
    await pagosYCostos(http, S.admin, ['lectura'], false);
  }
});

test('AUD-03 · proyección por módulo: Finanzas, Caja, órdenes y precios de lista según el permiso de cada módulo', () => {
  const lector = permisos => ({grants: permisos.map(permission => ({permission, scope: 'laboratorio', dentist_id: null}))});
  const ver = (permisos, entrada) => proyectarBitacora(entrada, lector(permisos)).data;
  const pago = {module: 'finanzas', entity: 'pago', action: 'pago_registrado', data: {folio: 'P-1', amount: '10.00', applied: '10.00', method: 'efectivo'}};
  assert.deepEqual(ver(['auditoria.leer'], pago), {folio: 'P-1', method: 'efectivo', importes_ocultos: 'amount, applied: requiere ver Finanzas'});
  assert.deepEqual(ver(['auditoria.leer', 'finanzas.leer'], pago), pago.data);
  const caja = {module: 'logistica', entity: 'efectivo', action: 'efectivo_conciliado', data: {folio: 'E-1', declarado: '5', contado: '4', diferencia: '-1'}};
  assert.deepEqual(ver(['auditoria.leer'], caja), {folio: 'E-1', importes_ocultos: 'contado, declarado, diferencia: requiere la Caja de Logística'});
  assert.deepEqual(ver(['logistica.caja'], caja), caja.data);
  const orden = {module: 'ordenes', entity: 'orden', action: 'orden_cancelada', data: {folio: 'O-1', credit_note: {folio: 'NC-1', amount: '9.00'}, amount_source: 'lista'}};
  assert.deepEqual(ver(['auditoria.leer'], orden).credit_note, {folio: 'NC-1'});
  assert.equal(ver(['auditoria.leer'], orden).amount_source, 'lista', 'el origen del importe no es un importe');
  assert.deepEqual(ver(['ordenes.economia'], orden), orden.data);
  const precio = {module: 'configuracion', entity: 'lista_precios', action: 'precio_actualizado', data: {lista: 'L-1', antes: '1.00', despues: '2.00', motivo: 'x'}};
  assert.deepEqual(ver(['auditoria.leer'], precio), {lista: 'L-1', motivo: 'x', importes_ocultos: 'antes, despues: requiere ver la economía de las órdenes'});
  // «antes/después» de otras entidades (p. ej., el nombre propio) no son importes.
  const nombre = {module: 'configuracion', entity: 'usuario', action: 'nombre_propio_cambiado', data: {antes: 'A', despues: 'B'}};
  assert.deepEqual(ver(['auditoria.leer'], nombre), nombre.data);
  // Una carga inicial cuenta líneas «sin costo»: es un conteo, no un costo.
  const carga = {module: 'inventarios', entity: 'carga', action: 'carga_inicial', data: {folio: 'C-1', without_cost: 3}};
  assert.deepEqual(ver(['auditoria.leer'], carga), carga.data);
});
