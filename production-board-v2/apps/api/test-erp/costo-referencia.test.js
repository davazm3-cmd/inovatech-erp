import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, ALMACEN_PRINCIPAL, sesionAdminSinCostos, cerrarAdminSinCostos} from './helpers.js';
import {ROLES} from '../src/roles-propuestos.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {leerCsv} from '../src/dominio/csv.js';

// AUD-35 y AUD-36 (David, 2026-10-07) sobre PostgreSQL real con los comandos reales:
//  · AUD-35: «Pagos y costos» captura el costo de referencia de un artículo con un comando propio (fijarCostoReferencia), solo
//    ese dato y sin inventario.configurar; editar el resto del artículo sigue exigiendo configurar. Así la carga inicial de
//    Almacén toma ese costo (AUD-22). Idempotente, con expected_revision y en la bitácora, sin exponer el monto a quien no ve
//    costos.
//  · AUD-36: una referencia cero cuenta como «sin referencia» también en la valuación: con cualquier método, el lote sale «sin
//    costo» (con aviso) en vez de valer $0, como ya hacía la carga; no suma a los totales y se cuenta aparte.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const ops = async key => (await uno('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).n;
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
let metodoOriginal = null;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'direccion', 'recepcion']) S[u] = await sesion(u);
  S.adminSC = await sesionAdminSinCostos();
  S.pyc = await soloPagosYCostos();
  metodoOriginal = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.costeo')).body.payload.metodo;
});
after(async () => {await cerrarAdminSinCostos(); await metodo(metodoOriginal); await app.close(); await owner.end();});

// Persona sintética con SOLO el rol real «Pagos y costos» (sin inventario.leer ni configurar), que le asigna Administración con
// el comando real asignarRol.
async function soloPagosYCostos() {
  const rol = await uno('SELECT id FROM roles WHERE laboratory_id=$1 AND label=$2', [lab, ROLES.pagos_costos.label]);
  const uid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `Pagos y costos AUD-35 ${sufijo} · SINTÉTICO`]);
  ok(await http.post(S.admin, `/api/v1/configuracion/usuarios/${uid}/roles`, {role_id: rol.id, miembro: true}));
  const s = await sesion(uid);
  const caps = new Set((await http.get(s, '/api/v1/session')).body.lab_capabilities);
  assert.ok(caps.has('inventario.costos') && !caps.has('inventario.configurar') && !caps.has('inventario.leer'));
  return s;
}
async function metodo(m) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.costeo')).body;
  if (cur.payload.metodo === m) return;
  ok(await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.costeo', {expected_revision: cur.revision, payload: {...cur.payload, metodo: m},
    reason: 'Prueba automatizada AUD-36 (sintético)'}));
}
// Artículo nuevo de Almacén (configura artículos, sin el permiso de costos): sin costo de referencia. `extra`: más datos del perfil.
async function articulo(extra = {}) {
  const code = codigo('ART');
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/articulos', {code, name: `Artículo AUD-35 ${code} · SINTÉTICO`, unit: 'g', category_code: 'acrilicos',
    ...extra}), 201);
  return {id: r.sku_id, code};
}
const perfil = id => uno(`SELECT s.display_name AS name,s.unit,p.category_code,p.reference_cost::text AS reference_cost,p.revision::text AS revision
  FROM skus s LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.id=$2`, [lab, id]);
// Todo lo que guarda el artículo (su fila y su perfil), para comprobar que el comando del costo de referencia no toca nada más.
const perfilCompleto = id => uno(`SELECT s.code,s.display_name AS name,s.unit,s.active,p.category_code,p.presentation,p.storage,p.purchase_unit,
    p.purchase_factor::text AS purchase_factor,p.reference_cost::text AS reference_cost,p.default_supplier_id,p.yield_per_unit::text AS yield_per_unit,p.yield_label,
    p.photo_key,p.notes,p.revision::text AS revision
  FROM skus s LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.id=$2`, [lab, id]);
const URL_COSTO = id => `/api/v1/inventario/articulos/${id}/costo-referencia`;
const fijar = (who, id, revision, costo, opts) => http.post(who, URL_COSTO(id), {expected_revision: revision, reference_cost: costo}, opts);
const fecha = async dias => (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).d;
// Entrada por la recepción general de Almacén (sin costo de compra): el lote toma el costo con la regla general.
async function recibir(skuId, quantity) {
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: ALMACEN_PRINCIPAL, reference: `AUD-36 ${sufijo}`,
    lines: [{sku_id: skuId, new_lot: {code: codigo('L'), expires_at: await fecha(300)}, quantity}]}), 201);
  return {lotId: r.lines[0].lot_id, movementId: r.lines[0].movement_id};
}
const costoLote = async (lotId, m) => uno(`SELECT unit_cost::numeric(14,4)::text AS c,cost_source AS f FROM inventory_lot_costs($1,$2) WHERE lot_id=$3`, [lab, m, lotId]);
const congelado = movementId => uno(`SELECT cost_estandar::text AS ce,source_estandar AS fe,cost_promedio::text AS cp,source_promedio AS fp,cost_lote::text AS cl,source_lote AS fl
  FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1 AND movement_id=$2`, [lab, movementId]);
async function auditoria() {
  const c = await owner.connect();
  try {return (await auditarInventario(c, config)).checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);}
  finally {c.release();}
}
// Entrada de la bitácora de esta operación, leída por la ruta con la sesión indicada.
async function bitacora(who, entityId, action) {
  const r = await http.get(who, `/api/v1/configuracion/auditoria?entidad_id=${entityId}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.items.filter(e => e.action === action);
}

test('AUD-35: una persona con solo «Pagos y costos» fija el costo de referencia (comando propio, idempotente, solo ese dato, en la bitácora) y la carga inicial de Almacén sin costo toma esa referencia', async () => {
  // Artículo con todo su perfil capturado: el comando del costo de referencia no debe tocar ninguno de esos datos.
  const proveedor = (await uno('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [lab])).id;
  const a = await articulo({presentation: 'Bolsa x 1 kg (ejemplo)', storage: 'Seco · temperatura ambiente (ejemplo)', purchase_unit: 'bolsa', purchase_factor: '1000',
    default_supplier_id: proveedor, yield_per_unit: '12', yield_label: 'piezas', photo_key: 'resina', notes: 'Perfil completo AUD-35 (EJEMPLO)'});
  // En Compras ve el artículo con su referencia (vacía) y la revisión de su perfil, sin abrir el catálogo de Inventarios.
  const cat = ok(await http.get(S.pyc, '/api/v1/inventario/compras/catalogos'));
  assert.equal(cat.costs_visible, true);
  assert.deepEqual(cat.articulos.filter(x => x.id === a.id).map(x => [x.reference_cost, x.profile_revision]), [[null, '1']]);
  assert.equal((await http.get(S.pyc, '/api/v1/inventario/articulos')).status, 403, 'el catálogo de Inventarios sigue con inventario.leer');
  const antes = await perfilCompleto(a.id);
  assert.ok(Object.entries(antes).every(([k, v]) => k === 'reference_cost' || v !== null), `perfil completo antes de fijar: ${JSON.stringify(antes)}`);
  const key = randomUUID();
  const r = await fijar(S.pyc, a.id, '1', '33.75', {key});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, {operation_id: key, sku_id: a.id, sku_code: a.code, revision: '2'}, 'el acuse no lleva el monto');
  assert.deepEqual((await fijar(S.pyc, a.id, '1', '33.75', {key})).body, r.body, 'reintento con la misma clave: el mismo acuse');
  const despues = await perfilCompleto(a.id);
  assert.deepEqual(despues, {...antes, reference_cost: '33.7500', revision: '2'}, 'solo cambian el costo de referencia y la revisión');
  const [entrada] = (await owner.query("SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='costo_referencia_fijado'", [lab, key])).rows;
  assert.deepEqual([entrada.actor_id, entrada.data], [S.pyc.user, {code: a.code, revision: '2', reference_cost_before: null, reference_cost: '33.75'}]);
  // Almacén edita después el resto del artículo sin mandar el costo: la referencia se conserva.
  ok(await http.post(S.almacen, `/api/v1/inventario/articulos/${a.id}`, {expected_revision: '2', name: `Artículo AUD-35 ${a.code} editado · SINTÉTICO`,
    category_code: 'acrilicos'}));
  assert.equal((await perfil(a.id)).reference_cost, '33.7500');
  // AUD-22: la carga inicial de Almacén sin costo toma esa referencia (congelada en la línea); Almacén no ve el monto.
  const csv = `articulo,almacen,lote,caducidad,cantidad\r\n${a.code},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},4`;
  const v = ok(await http.post(S.almacen, '/api/v1/inventario/carga-inicial/validacion', {csv, reference: `AUD-35 ${sufijo}`}));
  assert.deepEqual([v.summary.with_errors, v.summary.cost_from_reference, v.lines[0].cost_origin, v.lines[0].unit_cost], [0, 1, 'referencia', null]);
  const carga = ok(await http.post(S.almacen, '/api/v1/inventario/carga-inicial', {csv, reference: `AUD-35 ${sufijo}`, file_name: 'existencias.csv'}), 201);
  const linea = await uno(`SELECT x.unit_cost::text AS c,x.lot_id FROM inventory_initial_load_lines x WHERE x.laboratory_id=$1 AND x.load_id=$2`, [lab, carga.load_id]);
  assert.equal(linea.c, '33.7500');
  assert.deepEqual(await costoLote(linea.lot_id, 'identificado_por_lote'), {c: '33.7500', f: 'carga_inicial'});
  assert.deepEqual(await auditoria(), []);
});

test('AUD-35: sin el permiso de costos no se fija (403, sin registrar la operación); «Pagos y costos» no edita el resto del artículo; revisión vieja 409; el monto no llega a quien no ve costos', async () => {
  const a = await articulo();
  // Almacén (configura artículos) y quien configura y aprueba compras sin el permiso de costos (Administración de fábrica lo trae
  // desde el 2026-12-18): 403 sin operación.
  for (const who of [S.almacen, S.adminSC]) {
    const r = await fijar(who, a.id, '1', '12');
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(await ops(r.key), 0);
  }
  // «Pagos y costos» no edita nombre, unidad ni categoría: guardarArticulo sigue exigiendo inventario.configurar (y el comando
  // propio no acepta otros campos).
  const r1 = await http.post(S.pyc, `/api/v1/inventario/articulos/${a.id}`, {expected_revision: '1', name: 'Otro nombre', reference_cost: '12'});
  assert.equal(r1.status, 403, JSON.stringify(r1.body));
  assert.equal(await ops(r1.key), 0);
  assert.equal((await http.post(S.pyc, URL_COSTO(a.id), {expected_revision: '1', reference_cost: '12', name: 'Otro nombre'})).status, 400);
  for (const costo of ['-1', '1.23456', 'doce', '12345678901']) assert.equal((await fijar(S.pyc, a.id, '1', costo)).status, 400, costo);
  assert.equal((await fijar(S.pyc, randomUUID(), '1', '12')).status, 404);
  assert.deepEqual(await perfil(a.id), {name: `Artículo AUD-35 ${a.code} · SINTÉTICO`, unit: 'g', category_code: 'acrilicos', reference_cost: null, revision: '1'});
  // Revisión del perfil: compartida con la edición del artículo; una revisión vieja es 409 y el mensaje no lleva montos.
  ok(await fijar(S.pyc, a.id, '1', '21.4'));
  ok(await http.post(S.almacen, `/api/v1/inventario/articulos/${a.id}`, {expected_revision: '2', name: `Artículo AUD-35 ${a.code} · SINTÉTICO`, category_code: 'acrilicos'}));
  const tarde = await fijar(S.pyc, a.id, '2', '30');
  assert.deepEqual([tarde.status, tarde.body.code], [409, 'REVISION_CAMBIO'], JSON.stringify(tarde.body));
  assert.ok(!/21\.4/.test(tarde.body.message));
  // Quitar la referencia (null) también es solo ese dato.
  ok(await fijar(S.pyc, a.id, '3', null));
  assert.deepEqual(await perfil(a.id), {name: `Artículo AUD-35 ${a.code} · SINTÉTICO`, unit: 'g', category_code: 'acrilicos', reference_cost: null, revision: '4'});
  ok(await fijar(S.pyc, a.id, '4', '21.4'));
  // Nadie sin el permiso de costos recibe el monto: ni el catálogo, ni el detalle, ni las opciones de Compras.
  const art = ok(await http.get(S.almacen, `/api/v1/inventario/articulos/${a.id}`));
  assert.equal(art.sku.reference_cost, null);
  assert.equal(ok(await http.get(S.almacen, '/api/v1/inventario/articulos?estado=todos')).items.find(x => x.id === a.id).reference_cost, null);
  for (const who of [S.almacen, S.adminSC]) {
    const cat = ok(await http.get(who, '/api/v1/inventario/compras/catalogos'));
    assert.equal(cat.costs_visible, false);
    const fila = cat.articulos.find(x => x.id === a.id);
    assert.ok(fila && !('reference_cost' in fila) && !('profile_revision' in fila), JSON.stringify(fila));
  }
  // La bitácora: con los permisos de Administración sin «Pagos y costos» (auditoria.leer y cuentas por pagar, que no abre la
  // referencia: no es un precio de compra, AUD-40) se lee quién, qué y cuándo, sin el monto; Dirección (2026-10-22) y
  // Administración de fábrica (2026-12-18) traen «Pagos y costos» y lo ven.
  for (const who of [S.adminSC]) {
    const entradas = await bitacora(who, a.id, 'costo_referencia_fijado');
    assert.equal(entradas.length, 3);
    for (const e of entradas) {
      assert.ok(!('reference_cost' in e.data) && !('reference_cost_before' in e.data), JSON.stringify(e.data));
      assert.match(e.data.importes_ocultos, /reference_cost.*requiere «Pagos y costos»/);
      assert.equal(e.actor_id, S.pyc.user);
    }
  }
  for (const who of [S.direccion, S.admin]) {
    const entradas = await bitacora(who, a.id, 'costo_referencia_fijado');
    assert.deepEqual(entradas.map(e => e.data.reference_cost).sort(), ['21.4', '21.4', null].sort());
  }
});

test('AUD-35: un artículo sin perfil (revisión 0): «Pagos y costos» le fija la referencia, el perfil nace solo con ese dato y otra captura con la revisión 0 responde 409', async () => {
  // Fila de artículo sin perfil de Inventarios, como la que deja un alta anterior al catálogo (la escribe el dueño en la base de prueba).
  const id = randomUUID(), code = codigo('SINPERFIL');
  await owner.query('INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,$4,$5,true)', [lab, id, code, `Artículo AUD-35 ${code} · SINTÉTICO`, 'g']);
  const fila = ok(await http.get(S.pyc, '/api/v1/inventario/compras/catalogos')).articulos.find(x => x.id === id);
  assert.deepEqual([fila.reference_cost, fila.profile_revision], [null, '0']);
  const r = await fijar(S.pyc, id, '0', '7.25');
  assert.deepEqual([r.status, r.body.revision], [200, '1'], JSON.stringify(r.body));
  const p = await perfilCompleto(id);
  assert.deepEqual(p, {code, name: `Artículo AUD-35 ${code} · SINTÉTICO`, unit: 'g', active: true, category_code: null, presentation: null, storage: null,
    purchase_unit: null, purchase_factor: null, reference_cost: '7.2500', default_supplier_id: null, yield_per_unit: null, yield_label: null, photo_key: null,
    notes: null, revision: '1'});
  const otra = await fijar(S.pyc, id, '0', '8');
  assert.deepEqual([otra.status, otra.body.code], [409, 'REVISION_CAMBIO'], JSON.stringify(otra.body));
  assert.equal((await perfil(id)).reference_cost, '7.2500');
});

test('AUD-36: con cualquier método, el lote de un artículo con referencia cero sale «sin costo» (no $0): el costo congelado, la valuación, el detalle del lote y del artículo y Finanzas lo cuentan aparte y no suma; una referencia positiva sí vale', async () => {
  const cero = await articulo(), conRef = await articulo();
  ok(await fijar(S.pyc, cero.id, '1', '0'));
  ok(await fijar(S.pyc, conRef.id, '1', '12.5'));
  await pagosYCostos(http, S.admin, ['direccion']);
  try {
    // Totales antes de recibir: lo que se agregue sin costo no debe sumar.
    await metodo('estandar');
    const valorAntes = ok(await http.get(S.direccion, '/api/v1/inventario/valor'));
    const finAntes = ok(await http.get(S.direccion, '/api/v1/finanzas/inventario/valuacion'));
    const e0 = await recibir(cero.id, '5'), e1 = await recibir(conRef.id, '2');
    // Costo congelado de la entrada: con referencia cero, «sin costo» en los tres métodos; con 12.5, la referencia.
    assert.deepEqual(await congelado(e0.movementId), {ce: null, fe: 'sin_costo', cp: null, fp: 'sin_costo', cl: null, fl: 'sin_costo'});
    assert.deepEqual(await congelado(e1.movementId), {ce: '12.5000', fe: 'estandar', cp: '12.5000', fp: 'referencia', cl: '12.5000', fl: 'referencia'});
    // El promedio del artículo no queda en cero: sigue sin dato.
    assert.equal((await uno('SELECT avg::text AS a FROM inventory_cost_running WHERE laboratory_id=$1 AND sku_id=$2', [lab, cero.id])).a, null);
    for (const m of ['estandar', 'identificado_por_lote', 'promedio_ponderado']) {
      await metodo(m);
      assert.deepEqual(await costoLote(e0.lotId, m), {c: null, f: 'sin_costo'}, m);
      assert.deepEqual((await costoLote(e1.lotId, m)).c, '12.5000', m);
      // Valor de Inventarios: el artículo sale «sin costo» (valor nulo, una posición sin costo) y el total no lo suma.
      const v = ok(await http.get(S.direccion, '/api/v1/inventario/valor'));
      const fila = v.by_article.find(x => x.id === cero.id);
      assert.deepEqual([fila.valor, fila.sin_costo, fila.posiciones, fila.cost_source], [null, 1, 1, 'sin_costo'], `${m}: ${JSON.stringify(fila)}`);
      assert.deepEqual([v.by_article.find(x => x.id === conRef.id).valor], ['25.00'], m);
      const esperado = await uno(`SELECT sum(round(b.on_hand*lc.unit_cost,2))::text AS v,count(*) FILTER (WHERE lc.unit_cost IS NULL)::int AS sin
        FROM stock_balances b JOIN inventory_lot_costs($1,$2) lc ON lc.lot_id=b.lot_id WHERE b.laboratory_id=$1 AND b.on_hand>0`, [lab, m]);
      assert.deepEqual([v.totals.total, v.totals.posiciones_sin_costo], [esperado.v, esperado.sin], m);
      // Detalle del lote: valor nulo, posición sin costo y el aviso.
      const lote = ok(await http.get(S.direccion, `/api/v1/inventario/lotes/${e0.lotId}`));
      assert.deepEqual([lote.costs.method, lote.value, lote.positions[0].unit_cost, lote.positions[0].value, lote.positions[0].cost_source], [m, null, null, null, 'sin_costo']);
      const aviso = lote.alerts.find(x => x.kind === 'sin_costo');
      assert.ok(aviso, JSON.stringify(lote.alerts));
      assert.match(aviso.text, /^Lote sin costo: .*\(o lo tiene en cero\)\. No suma al valor del inventario y nunca se toma como cero\.$/);
      assert.ok(!ok(await http.get(S.direccion, `/api/v1/inventario/lotes/${e1.lotId}`)).alerts.some(x => x.kind === 'sin_costo'), 'el lote con costo no lleva el aviso');
      // Detalle del artículo: valor desconocido (no $0) y la posición sin costo contada.
      const art = ok(await http.get(S.direccion, `/api/v1/inventario/articulos/${cero.id}`));
      assert.deepEqual([art.totals.value, art.totals.sin_costo], [null, 1], m);
      assert.deepEqual([ok(await http.get(S.direccion, `/api/v1/inventario/articulos/${conRef.id}`)).totals.value], ['25.00']);
    }
    // Totales con el método estándar: el lote con referencia cero no suma y se cuenta como posición sin costo.
    await metodo('estandar');
    const valorDespues = ok(await http.get(S.direccion, '/api/v1/inventario/valor'));
    const suma = async (a, b) => (await uno('SELECT ($1::numeric+$2::numeric)::numeric(14,2)::text AS t', [a, b])).t;
    assert.deepEqual([valorDespues.totals.total, valorDespues.totals.posiciones_sin_costo], [await suma(valorAntes.totals.total, '25.00'), valorAntes.totals.posiciones_sin_costo + 1]);
    const finDespues = ok(await http.get(S.direccion, '/api/v1/finanzas/inventario/valuacion'));
    assert.deepEqual([finDespues.totals.total, finDespues.totals.posiciones_sin_costo], [await suma(finAntes.totals.total, '25.00'), finAntes.totals.posiciones_sin_costo + 1]);
    assert.equal(finDespues.totals.total, valorDespues.totals.total, 'Finanzas y Inventarios, el mismo total');
    // La exportación del valor tampoco lo cuenta en cero: valor vacío, una posición sin costo y procedencia «Sin costo».
    const exportado = await http.get(S.direccion, '/api/v1/inventario/valor.csv');
    assert.equal(exportado.status, 200);
    const {filas} = leerCsv(exportado.body);
    const filaCsv = filas.find(f => f[0] === cero.code);
    assert.deepEqual(['Valor en almacén', 'Posiciones sin costo', 'Procedencia del costo'].map(c => filaCsv[filas[0].indexOf(c)]), ['', '1', 'Sin costo']);
    // Una salida del lote sin costo tampoco vale cero: su merma queda sin costo.
    const merma = ok(await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: e0.lotId, warehouse_id: ALMACEN_PRINCIPAL, quantity: '1',
      reason_code: 'manipulacion', note: 'AUD-36 (prueba)'}), 201);
    assert.deepEqual(await congelado(merma.movement_id), {ce: null, fe: 'sin_costo', cp: null, fp: 'sin_costo', cl: null, fl: 'sin_costo'});
    // Con una referencia positiva el mismo lote vale (estándar, en vivo); lo congelado no se reescribe.
    const rev = (await perfil(cero.id)).revision;
    ok(await fijar(S.pyc, cero.id, rev, '7'));
    assert.deepEqual(await costoLote(e0.lotId, 'estandar'), {c: '7.0000', f: 'estandar'});
    assert.equal(ok(await http.get(S.direccion, `/api/v1/inventario/lotes/${e0.lotId}`)).value, '28.00');
    assert.deepEqual(await congelado(e0.movementId), {ce: null, fe: 'sin_costo', cp: null, fp: 'sin_costo', cl: null, fl: 'sin_costo'});
    assert.deepEqual(await auditoria(), []);
  } finally {
    await pagosYCostos(http, S.admin, ['direccion'], false);
  }
});

test('AUD-36: la carga inicial de un artículo con referencia cero deja el lote «sin costo» en la carga y en la valuación, con cualquier método; quien no ve costos no recibe el aviso del lote', async () => {
  const cero = await articulo();
  ok(await fijar(S.pyc, cero.id, '1', '0'));
  const csv = `articulo,almacen,lote,caducidad,cantidad\r\n${cero.code},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},3`;
  const v = ok(await http.post(S.almacen, '/api/v1/inventario/carga-inicial/validacion', {csv, reference: `AUD-36 ${sufijo}`}));
  assert.deepEqual([v.lines[0].cost_origin, v.summary.without_cost], ['sin_costo', 1]);
  const carga = ok(await http.post(S.almacen, '/api/v1/inventario/carga-inicial', {csv, reference: `AUD-36 ${sufijo}`, file_name: 'existencias.csv'}), 201);
  const linea = await uno('SELECT unit_cost,lot_id,movement_id FROM inventory_initial_load_lines WHERE laboratory_id=$1 AND load_id=$2', [lab, carga.load_id]);
  assert.equal(linea.unit_cost, null);
  assert.deepEqual(await congelado(linea.movement_id), {ce: null, fe: 'sin_costo', cp: null, fp: 'sin_costo', cl: null, fl: 'sin_costo'});
  for (const m of ['estandar', 'identificado_por_lote', 'promedio_ponderado']) assert.deepEqual(await costoLote(linea.lot_id, m), {c: null, f: 'sin_costo'}, m);
  // Almacén (sin el permiso de costos) lee el lote sin costos y sin el aviso de costo.
  const lote = ok(await http.get(S.almacen, `/api/v1/inventario/lotes/${linea.lot_id}`));
  assert.deepEqual([lote.costs.visible, lote.value], [false, null]);
  assert.ok(!lote.alerts.some(x => x.kind === 'sin_costo') && lote.positions.every(p => !('unit_cost' in p)), JSON.stringify(lote.alerts));
  assert.deepEqual(await auditoria(), []);
});
