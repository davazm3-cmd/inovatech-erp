import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';

// D17 (David, 2026-10-04; migración 046): carga inicial de inventario por CSV validada, sobre PostgreSQL real con los comandos
// reales. Validación sin efectos; carga todo o nada; costo explícito («carga_inicial») o desconocido (nunca cero); «no caduca»
// por categoría (D18); una posición con movimientos no admite carga; tipo visible «carga inicial» en el kardex.
// AUD-22 (David, 2026-10-06; R15): Almacén carga cantidades, lotes y caducidades. El costo de cada lote lo captura quien tiene
// el permiso de costos (aquí, Almacén con el rol real «Pagos y costos», asignado y retirado con el comando real asignarRol) o
// sale del costo de referencia del artículo, congelado al registrar; sin referencia, el lote queda sin costo. Si Almacén envía
// costos, 403.
let app, http;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
const CABECERA = 'articulo,almacen,lote,caducidad,cantidad,costo_unitario,documento';

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'tecnico']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

async function ajuste(scope, cambios) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios},
    reason: 'Prueba automatizada D17 (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur.payload;
}
// Artículo nuevo de Almacén; con `referencia`, su costo de referencia (exige el permiso de costos: quien llama ya se lo dio).
async function articulo(categoria, referencia = undefined) {
  const code = codigo('ART');
  const r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code, name: `Artículo carga inicial ${code} · SINTÉTICO`, unit: 'g', category_code: categoria,
    ...(referencia === undefined ? {} : {reference_cost: referencia})});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return code;
}
// Almacén con el rol real «Pagos y costos» mientras corre `fn` (comando real asignarRol, retirado al terminar).
async function conPagosYCostos(fn) {
  await pagosYCostos(http, S.admin, ['almacen']);
  try {return await fn();} finally {await pagosYCostos(http, S.admin, ['almacen'], false);}
}
const fecha = async dias => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).rows[0].d;
const validar = (csv, who = S.almacen) => http.post(who, '/api/v1/inventario/carga-inicial/validacion', {csv, reference: `Prueba ${sufijo}`});
const cargar = (csv, who = S.almacen, opts = {}) => http.post(who, '/api/v1/inventario/carga-inicial', {csv, reference: `Prueba ${sufijo}`, file_name: 'existencias.csv'}, opts);
const cuenta = async (tabla, extra = '') => (await owner.query(`SELECT count(*)::int AS n FROM ${tabla} WHERE laboratory_id=$1 ${extra}`, [lab])).rows[0].n;
const ops = async key => (await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0].n;
const tablas = async () => [await cuenta('stock_lots'), await cuenta('stock_movements'), await cuenta('inventory_initial_loads')];
const lineasCargadas = async loadId => (await owner.query(`SELECT x.line,x.unit_cost::text AS costo,c.cost_promedio::text AS prom,c.source_promedio AS fuente,
    c.cost_lote::text AS cl,c.source_lote AS fl,lc.unit_cost::numeric(14,4)::text AS lote_costo,lc.cost_source AS lote_fuente
  FROM inventory_initial_load_lines x JOIN inventory_movement_cost_snapshots c ON (c.laboratory_id,c.movement_id)=(x.laboratory_id,x.movement_id)
  LEFT JOIN inventory_lot_costs($1,'identificado_por_lote') lc ON lc.lot_id=x.lot_id
  WHERE x.laboratory_id=$1 AND x.load_id=$2 ORDER BY x.line`, [lab, loadId])).rows;
const bitacora = async key => (await owner.query("SELECT id::text AS id,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='carga_inicial'", [lab, key])).rows[0];
async function auditoria() {
  const c = await owner.connect();
  try {return (await auditarInventario(c, config)).checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);}
  finally {c.release();}
}
// El mismo aviso sin referencia y con referencia cero: decirle a Almacén que la referencia es cero sería mostrarle un costo.
const SIN_REFERENCIA = /^Sin costo: el artículo no tiene costo de referencia \(o lo tiene en cero\); el lote queda con costo «desconocido» \(nunca cero\)\.$/;

test('D17: la validación señala cada error y aviso por línea sin escribir nada; con errores, la carga se rechaza entera', async () => {
  const antes = await ajuste('inventario.caducidad', {categorias_sin_caducidad: ['aleaciones']});
  try {
    const a = await articulo('acrilicos'), b = await articulo('aleaciones');
    // AUD-22: Almacén no envía costos; los artículos nuevos no tienen costo de referencia (SKU-COCR, de la semilla, sí).
    const csv = [CABECERA,
      `${a},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},10,,FAC-1`,
      `${b},ALMACEN-PRINCIPAL,${codigo('L')},,3,,`,
      `NO-EXISTE-${sufijo},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},1,,`,
      `${a},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},cero,,`,
      `SKU-COCR,ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},1,,`,
      `${a},ALMACEN-PRINCIPAL,${codigo('LV')},${await fecha(-10)},2,,`,
      `${a},ALMACEN-PRINCIPAL,,${await fecha(300)},1,,`,
      `${a},ALMACEN-PRINCIPAL,${codigo('L')},,1,,`].join('\r\n');
    const tablasAntes = await tablas();
    const r = await validar(csv);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const v = r.body;
    assert.deepEqual(v.general_errors, []);
    assert.deepEqual(v.lines.map(l => [l.line, l.errors.length > 0, l.warnings.length > 0]),
      [[1, false, true], [2, false, true], [3, true, false], [4, true, true], [5, true, false], [6, false, true], [7, true, true], [8, true, true]]);
    assert.match(v.lines[2].errors[0], /no existe/);
    assert.match(v.lines[3].errors[0], /Cantidad inválida/);
    assert.match(v.lines[4].errors[0], /ya tiene movimientos/);
    assert.match(v.lines[5].warnings[0], /venció/);
    assert.match(v.lines[6].errors[0], /Falta el lote/);
    assert.match(v.lines[7].errors[0], /Falta la caducidad/);
    assert.equal(v.lines[1].expires_at, 'infinity');
    assert.match(v.lines[1].warnings[0], SIN_REFERENCIA);
    // De dónde saldrá cada costo; Almacén no ve montos (tampoco el de referencia de SKU-COCR).
    assert.deepEqual(v.lines.map(l => l.cost_origin), ['sin_costo', 'sin_costo', null, 'sin_costo', 'referencia', 'sin_costo', 'sin_costo', 'sin_costo']);
    assert.ok(v.costs_visible === false && v.lines.every(l => l.unit_cost === null), JSON.stringify(v.lines.map(l => l.unit_cost)));
    assert.deepEqual([v.summary.lines, v.summary.with_errors, v.summary.cost_from_reference, v.summary.without_cost], [8, 5, 1, 6]);
    const c = await cargar(csv);
    assert.deepEqual([c.status, c.body.code], [422, 'CARGA_INVALIDA']);
    assert.match(c.body.message, /5 de 8 líneas con errores/);
    assert.deepEqual(await tablas(), tablasAntes, 'nada se escribe');
    // Errores del archivo: columnas desconocidas o faltantes, comilla abierta. costo_unitario y documento son opcionales (AUD-22).
    assert.match((await validar('articulo,almacen,lote,caducidad,precio\r\nX,Y,Z,,1')).body.general_errors.join(' '), /Columnas desconocidas: precio.*Faltan columnas: cantidad\./);
    assert.match((await validar(`${CABECERA}\r\n"A,B`)).body.general_errors[0], /comilla sin cerrar/);
    // Sin el permiso de ajuste no se valida ni se carga.
    assert.equal((await validar(csv, S.tecnico)).status, 403);
    assert.equal((await cargar(csv, S.tecnico)).status, 403);
  } finally {await ajuste('inventario.caducidad', {categorias_sin_caducidad: antes.categorias_sin_caducidad ?? []});}
});

test('D17: un archivo válido entra todo: lotes, entradas «carga inicial», costo explícito o desconocido, «no caduca»; no se repite sobre la misma posición', async () => {
  const antes = await ajuste('inventario.caducidad', {categorias_sin_caducidad: ['aleaciones']});
  try {
    const a = await articulo('acrilicos'), b = await articulo('aleaciones');
    const la = codigo('L'), lb = codigo('L'), lv = codigo('LV');
    // Punto y coma como separador y BOM, como lo guarda Excel en algunas configuraciones.
    const csv = `﻿${CABECERA.replaceAll(',', ';')}\r\n${a};ALMACEN-PRINCIPAL;${la};${await fecha(300)};10;100.5;FAC-1\r\n${b};ALMACEN-PRINCIPAL;${lb};;3;;\r\n`
      + `${a};PRODUCCION;${lv};${await fecha(-10)};2;5;"Remisión 7, caja 2"\r\n`;
    // AUD-22: los costos explícitos los captura quien tiene el permiso de costos (Almacén con «Pagos y costos» en esta prueba).
    await conPagosYCostos(async () => {
      const v = (await validar(csv)).body;
      assert.equal(v.summary.with_errors, 0, JSON.stringify(v.lines));
      assert.deepEqual([v.costs_visible, v.lines.map(l => [l.cost_origin, l.unit_cost])], [true, [['capturado', '100.5'], ['sin_costo', null], ['capturado', '5']]]);
      assert.deepEqual([v.summary.cost_captured, v.summary.cost_from_reference, v.summary.without_cost], [2, 0, 1]);
      const key = randomUUID();
      const r = await cargar(csv, S.almacen, {key});
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.match(r.body.folio, /^CI-\d{5}$/);
      assert.deepEqual([r.body.line_count, r.body.created_lots], [3, 3]);
      const again = await cargar(csv, S.almacen, {key});
      assert.deepEqual([again.status, again.body.load_id], [201, r.body.load_id], 'la misma clave devuelve el mismo acuse');
      // Libro mayor y costo congelado (al confirmar): procedencia «carga_inicial» con costo; sin costo, la regla general.
      const filas = (await owner.query(`SELECT s.code AS sku,l.code AS lote,l.expires_at::text AS e,w.code AS alm,m.movement_type AS t,m.quantity::text AS q,
          x.unit_cost::text AS costo,c.cost_promedio::text AS prom,c.source_promedio AS fuente,c.cost_lote::text AS cl,c.source_lote AS fl,x.document
        FROM inventory_initial_load_lines x JOIN stock_movements m ON (m.laboratory_id,m.id)=(x.laboratory_id,x.movement_id)
        JOIN skus s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(x.laboratory_id,x.lot_id)
        JOIN warehouses w ON (w.laboratory_id,w.id)=(x.laboratory_id,x.warehouse_id)
        JOIN inventory_movement_cost_snapshots c ON (c.laboratory_id,c.movement_id)=(x.laboratory_id,x.movement_id)
        WHERE x.laboratory_id=$1 AND x.load_id=$2 ORDER BY x.line`, [lab, r.body.load_id])).rows;
      assert.deepEqual(filas.map(f => [f.sku, f.lote, f.alm, f.t, f.q, f.costo, f.prom, f.fuente, f.cl, f.fl]), [
        [a, la, 'ALMACEN-PRINCIPAL', 'recepcion', '10.0000', '100.5000', '100.5000', 'carga_inicial', '100.5000', 'carga_inicial'],
        [b, lb, 'ALMACEN-PRINCIPAL', 'recepcion', '3.0000', null, null, 'sin_costo', null, 'sin_costo'],
        [a, lv, 'PRODUCCION', 'recepcion', '2.0000', '5.0000', '5.0000', 'carga_inicial', '5.0000', 'carga_inicial']]);
      assert.deepEqual(filas.map(f => f.e === 'infinity'), [false, true, false], '«no caduca» solo en aleaciones');
      assert.equal(filas[2].document, 'Remisión 7, caja 2');
      // Kardex: tipo visible «carga inicial» con su folio; el lote vencido queda caducado (no elegible).
      const sku = (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, a])).rows[0].id;
      const k = (await http.get(S.almacen, `/api/v1/inventario/kardex?sku_id=${sku}`)).body.items;
      assert.ok(k.length === 2 && k.every(m => m.kind === 'carga_inicial' && m.origin.initial_load.folio === r.body.folio), JSON.stringify(k));
      const ex = (await http.get(S.admin, `/api/v1/inventario/existencias?q=${lv}`)).body.items[0];
      assert.deepEqual([ex.state, ex.eligible], ['caducado', false]);
      // Historial y detalle.
      const lista = (await http.get(S.almacen, '/api/v1/inventario/cargas-iniciales')).body.items;
      assert.ok(lista.some(x => x.id === r.body.load_id && x.line_count === 3 && x.without_cost === 1));
      const det = (await http.get(S.almacen, `/api/v1/inventario/cargas-iniciales/${r.body.load_id}`)).body;
      assert.deepEqual(det.lines.map(l => [l.line, l.lot_code, l.without_cost]), [[1, la, false], [2, lb, true], [3, lv, false]]);
      // La bitácora: de dónde salió el costo de cada línea.
      assert.deepEqual((await bitacora(key)).data.procedencia_lineas, {capturado: ['1', '3'], referencia: [], desconocido: ['2']});
      // La misma posición ya tiene movimientos: una segunda carga no aplica.
      const otra = await cargar(`${CABECERA}\r\n${a},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},1,1,`);
      assert.deepEqual([otra.status, otra.body.code], [422, 'CARGA_INVALIDA']);
      assert.match(otra.body.message, /ya tiene movimientos/);
    });
    assert.deepEqual(await auditoria(), []);
  } finally {await ajuste('inventario.caducidad', {categorias_sin_caducidad: antes.categorias_sin_caducidad ?? []});}
});

// ── AUD-22 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-22: sin el permiso de costos, un costo en el archivo rechaza la validación y la carga completas con 403 y nada se registra; con la columna vacía o sin ella, pasan', async () => {
  const caps = new Set((await http.get(S.almacen, '/api/v1/session')).body.lab_capabilities);
  assert.ok(caps.has('inventario.ajustar') && !caps.has('inventario.costos'), 'Almacén carga sin el permiso de costos');
  const a = await articulo('acrilicos');
  const lote = codigo('L'), vence = await fecha(300);
  const antes = await tablas();
  // Basta un costo en una línea: la petición completa se rechaza (también con punto y coma y la columna escrita de otra forma).
  for (const csv of [`${CABECERA}\r\n${a},ALMACEN-PRINCIPAL,${lote},${vence},4,,\r\n${a},PRODUCCION,${lote},${vence},2,9.5,`,
    `articulo;almacen;lote;caducidad;cantidad;Costo Unitario\r\n${a};ALMACEN-PRINCIPAL;${lote};${vence};4;0`]) {
    let r = await validar(csv);
    assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(r.body));
    assert.match(r.body.message, /permiso de costos/);
    r = await cargar(csv);
    assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(r.body));
    assert.equal(await ops(r.key), 0, 'el rechazo no reserva la operación');
  }
  assert.deepEqual(await tablas(), antes, 'nada se escribe');
  // Con la columna vacía o sin la columna: se valida y se carga.
  let r = await validar(`${CABECERA}\r\n${a},ALMACEN-PRINCIPAL,${lote},${vence},4,,`);
  assert.deepEqual([r.status, r.body.summary?.with_errors], [200, 0], JSON.stringify(r.body));
  const sinColumna = `articulo,almacen,lote,caducidad,cantidad,documento\r\n${a},ALMACEN-PRINCIPAL,${lote},${vence},4,REM-${sufijo}`;
  r = await validar(sinColumna);
  assert.deepEqual([r.status, r.body.summary?.with_errors, r.body.lines?.[0].cost_origin], [200, 0, 'sin_costo'], JSON.stringify(r.body));
  r = await cargar(sinColumna);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual((await lineasCargadas(r.body.load_id)).map(l => [l.costo, l.lote_fuente]), [[null, 'sin_costo']]);
});

test('AUD-22: sin costo capturado, el lote toma el costo de referencia del artículo, congelado al registrar; sin referencia (o en cero) queda sin costo y la vista previa lo dice; Almacén no ve montos y la bitácora dice la procedencia sin montos', async () => {
  // El costo de referencia lo fija quien tiene el permiso de costos (y configura artículos).
  const [conRef, cero] = await conPagosYCostos(async () => [await articulo('acrilicos', '40.2581'), await articulo('acrilicos', '0')]);
  const sinRef = await articulo('acrilicos');
  const vence = await fecha(300);
  const csv = `articulo,almacen,lote,caducidad,cantidad\r\n${conRef},ALMACEN-PRINCIPAL,${codigo('L')},${vence},3\r\n${sinRef},ALMACEN-PRINCIPAL,${codigo('L')},${vence},2\r\n`
    + `${cero},ALMACEN-PRINCIPAL,${codigo('L')},${vence},1`;
  const v = (await validar(csv)).body;
  assert.equal(v.summary.with_errors, 0, JSON.stringify(v.lines));
  assert.deepEqual(v.lines.map(l => [l.cost_origin, l.unit_cost]), [['referencia', null], ['sin_costo', null], ['sin_costo', null]]);
  assert.deepEqual(v.lines.map(l => l.warnings), [[], [v.lines[1].warnings[0]], [v.lines[2].warnings[0]]]);
  assert.match(v.lines[1].warnings[0], SIN_REFERENCIA);
  // Revisión de aud/compras: la línea con referencia cero lleva el mismo aviso que la que no tiene referencia (Almacén no
  // distingue un costo de referencia en cero de ninguno).
  assert.equal(v.lines[2].warnings[0], v.lines[1].warnings[0]);
  assert.ok(!/es cero/.test(JSON.stringify(v)), 'la vista previa no le dice a Almacén que la referencia es cero');
  assert.deepEqual([v.costs_visible, v.summary.cost_from_reference, v.summary.without_cost, v.summary.cost_captured], [false, 1, 2, 0]);
  assert.ok(!JSON.stringify(v).includes('40.2581'), 'la vista previa no lleva el costo de referencia a Almacén');
  const key = randomUUID();
  const r = await cargar(csv, S.almacen, {key});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // La línea guarda la referencia; la valuación la toma como el costo del lote («carga_inicial»). Sin referencia: sin costo.
  // AUD-36 (2026-10-07): con referencia cero, también sin costo en la valuación (antes el lote valía $0 por la referencia).
  const esperado = [
    {line: 1, costo: '40.2581', prom: '40.2581', fuente: 'carga_inicial', cl: '40.2581', fl: 'carga_inicial', lote_costo: '40.2581', lote_fuente: 'carga_inicial'},
    {line: 2, costo: null, prom: null, fuente: 'sin_costo', cl: null, fl: 'sin_costo', lote_costo: null, lote_fuente: 'sin_costo'},
    {line: 3, costo: null, prom: null, fuente: 'sin_costo', cl: null, fl: 'sin_costo', lote_costo: null, lote_fuente: 'sin_costo'}];
  assert.deepEqual(await lineasCargadas(r.body.load_id), esperado);
  // Congelado: cambiar después la referencia no cambia el costo de la carga ni el del lote.
  await conPagosYCostos(async () => {
    const id = (await owner.query('SELECT s.id,p.revision::text AS rev FROM skus s JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.code=$2',
      [lab, conRef])).rows[0];
    const e = await http.post(S.almacen, `/api/v1/inventario/articulos/${id.id}`, {expected_revision: id.rev, name: `Artículo carga inicial ${conRef} · SINTÉTICO`,
      category_code: 'acrilicos', reference_cost: '55'});
    assert.equal(e.status, 200, JSON.stringify(e.body));
  });
  assert.deepEqual((await lineasCargadas(r.body.load_id))[0], esperado[0]);
  // Almacén ve qué líneas quedaron sin costo, sin montos; quien tiene el permiso, el costo congelado.
  const det = (await http.get(S.almacen, `/api/v1/inventario/cargas-iniciales/${r.body.load_id}`)).body;
  assert.deepEqual(det.lines.map(l => [l.unit_cost, l.without_cost]), [[null, false], [null, true], [null, true]]);
  await conPagosYCostos(async () => {
    const conCostos = (await http.get(S.almacen, `/api/v1/inventario/cargas-iniciales/${r.body.load_id}`)).body;
    assert.deepEqual(conCostos.lines.map(l => l.unit_cost), ['40.2581', null, null]);
  });
  // La bitácora dice de dónde salió cada costo, sin montos, y Administración (auditoria.leer, sin costos) lo lee completo.
  const entrada = await bitacora(key);
  assert.deepEqual([entrada.data.procedencia, entrada.data.procedencia_lineas, entrada.data.without_cost],
    [{capturado: 0, referencia: 1, desconocido: 2}, {capturado: [], referencia: ['1'], desconocido: ['2', '3']}, 2]);
  assert.ok(!JSON.stringify(entrada.data).includes('40.2581'), JSON.stringify(entrada.data));
  const api = await http.get(S.admin, `/api/v1/configuracion/auditoria?entidad_id=${r.body.load_id}`);
  assert.equal(api.status, 200, JSON.stringify(api.body));
  const vista = api.body.items.find(e => e.action === 'carga_inicial');
  assert.deepEqual([vista.data.procedencia, vista.data.importes_ocultos], [{capturado: 0, referencia: 1, desconocido: 2}, undefined], JSON.stringify(vista.data));
  assert.deepEqual(await auditoria(), []);
});

test('AUD-22: quien tiene el permiso de costos (Almacén con el rol real «Pagos y costos») captura el costo de cada lote; una línea vacía toma la referencia y la vista previa le muestra los montos', async () => {
  await conPagosYCostos(async () => {
    const conRef = await articulo('acrilicos', '12.5'), libre = await articulo('acrilicos');
    const vence = await fecha(300);
    const csv = `${CABECERA}\r\n${libre},ALMACEN-PRINCIPAL,${codigo('L')},${vence},4,7.75,FAC-${sufijo}\r\n${conRef},ALMACEN-PRINCIPAL,${codigo('L')},${vence},2,,\r\n`
      + `${conRef},PRODUCCION,${codigo('L')},${vence},1,13.1,`;
    const v = (await validar(csv)).body;
    assert.equal(v.summary.with_errors, 0, JSON.stringify(v.lines));
    assert.deepEqual([v.costs_visible, v.lines.map(l => [l.cost_origin, l.unit_cost])],
      [true, [['capturado', '7.75'], ['referencia', '12.5000'], ['capturado', '13.1']]]);
    assert.deepEqual([v.summary.cost_captured, v.summary.cost_from_reference, v.summary.without_cost], [2, 1, 0]);
    const key = randomUUID();
    const r = await cargar(csv, S.almacen, {key});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual((await lineasCargadas(r.body.load_id)).map(l => [l.costo, l.fuente]),
      [['7.7500', 'carga_inicial'], ['12.5000', 'carga_inicial'], ['13.1000', 'carga_inicial']]);
    assert.deepEqual((await bitacora(key)).data.procedencia_lineas, {capturado: ['1', '3'], referencia: ['2'], desconocido: []});
  });
  assert.deepEqual(await auditoria(), []);
});

// Revisión de aud/compras: el costo capturado cabe en la línea (numeric(14,4): hasta 10 enteros y 4 decimales). Antes la
// validación admitía 12 enteros y la carga fallaba al insertar, con un error del servidor en vez de la línea señalada.
test('AUD-22 (revisión): un costo capturado de más de 10 enteros es un error de su línea y la carga responde 422 sin escribir nada; uno de 10 enteros es válido', async () => {
  await conPagosYCostos(async () => {
    const a = await articulo('acrilicos');
    const vence = await fecha(300);
    // La segunda línea (10 enteros, el máximo de la columna) es válida: solo se valida, para no dejar en la base compartida
    // de la suite un lote con un costo así.
    const grande = `${CABECERA}\r\n${a},ALMACEN-PRINCIPAL,${codigo('L')},${vence},1,12345678901,\r\n${a},PRODUCCION,${codigo('L')},${vence},1,9999999999.9999,`;
    const v = (await validar(grande)).body;
    assert.deepEqual(v.lines.map(l => [l.errors.length > 0, l.cost_origin, l.unit_cost]), [[true, null, null], [false, 'capturado', '9999999999.9999']],
      JSON.stringify(v.lines));
    assert.match(v.lines[0].errors[0], /^Costo unitario inválido «12345678901»: un número mayor que cero y menor que diez mil millones, con punto decimal y hasta 4 decimales; déjalo vacío/);
    const antes = await tablas();
    const r = await cargar(grande);
    assert.deepEqual([r.status, r.body.code], [422, 'CARGA_INVALIDA'], JSON.stringify(r.body));
    assert.match(r.body.message, /línea 1: Costo unitario inválido/);
    assert.deepEqual(await tablas(), antes, 'nada se escribe');
  });
});
