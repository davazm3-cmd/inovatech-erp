import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';

// D17 (David, 2026-10-04; migración 046): carga inicial de inventario por CSV validada, sobre PostgreSQL real con los comandos
// reales. Validación sin efectos; carga todo o nada; costo explícito («carga_inicial») o desconocido (nunca cero); «no caduca»
// por categoría (D18); una posición con movimientos no admite carga; tipo visible «carga inicial» en el kardex.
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
async function articulo(categoria) {
  const code = codigo('ART');
  const r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code, name: `Artículo carga inicial ${code} · SINTÉTICO`, unit: 'g', category_code: categoria});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return code;
}
const fecha = async dias => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).rows[0].d;
const validar = (csv, who = S.almacen) => http.post(who, '/api/v1/inventario/carga-inicial/validacion', {csv, reference: `Prueba ${sufijo}`});
const cargar = (csv, who = S.almacen, opts = {}) => http.post(who, '/api/v1/inventario/carga-inicial', {csv, reference: `Prueba ${sufijo}`, file_name: 'existencias.csv'}, opts);
const cuenta = async (tabla, extra = '') => (await owner.query(`SELECT count(*)::int AS n FROM ${tabla} WHERE laboratory_id=$1 ${extra}`, [lab])).rows[0].n;
async function auditoria() {
  const c = await owner.connect();
  try {return (await auditarInventario(c, config)).checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);}
  finally {c.release();}
}

test('D17: la validación señala cada error y aviso por línea sin escribir nada; con errores, la carga se rechaza entera', async () => {
  const antes = await ajuste('inventario.caducidad', {categorias_sin_caducidad: ['aleaciones']});
  try {
    const a = await articulo('acrilicos'), b = await articulo('aleaciones');
    const csv = [CABECERA,
      `${a},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},10,100.5,FAC-1`,
      `${b},ALMACEN-PRINCIPAL,${codigo('L')},,3,,`,
      `NO-EXISTE-${sufijo},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},1,1,`,
      `${a},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},cero,1,`,
      `SKU-COCR,ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},1,1,`,
      `${a},ALMACEN-PRINCIPAL,${codigo('LV')},${await fecha(-10)},2,5,`,
      `${a},ALMACEN-PRINCIPAL,,${await fecha(300)},1,1,`,
      `${a},ALMACEN-PRINCIPAL,${codigo('L')},,1,1,`].join('\r\n');
    const tablasAntes = [await cuenta('stock_lots'), await cuenta('stock_movements'), await cuenta('inventory_initial_loads')];
    const r = await validar(csv);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const v = r.body;
    assert.deepEqual(v.general_errors, []);
    assert.deepEqual(v.lines.map(l => [l.line, l.errors.length > 0, l.warnings.length > 0]),
      [[1, false, false], [2, false, true], [3, true, false], [4, true, false], [5, true, false], [6, false, true], [7, true, false], [8, true, false]]);
    assert.match(v.lines[2].errors[0], /no existe/);
    assert.match(v.lines[3].errors[0], /Cantidad inválida/);
    assert.match(v.lines[4].errors[0], /ya tiene movimientos/);
    assert.match(v.lines[5].warnings[0], /venció/);
    assert.match(v.lines[6].errors[0], /Falta el lote/);
    assert.match(v.lines[7].errors[0], /Falta la caducidad/);
    assert.deepEqual([v.lines[1].expires_at, v.lines[1].warnings[0]], ['infinity', 'Sin costo: queda «desconocido» (nunca cero).']);
    assert.deepEqual([v.summary.lines, v.summary.with_errors], [8, 5]);
    const c = await cargar(csv);
    assert.deepEqual([c.status, c.body.code], [422, 'CARGA_INVALIDA']);
    assert.match(c.body.message, /5 de 8 líneas con errores/);
    assert.deepEqual([await cuenta('stock_lots'), await cuenta('stock_movements'), await cuenta('inventory_initial_loads')], tablasAntes, 'nada se escribe');
    // Errores del archivo: columnas desconocidas o faltantes, comilla abierta.
    assert.match((await validar('articulo,almacen,lote,caducidad,cantidad,precio\r\nX,Y,Z,,1,1')).body.general_errors.join(' '), /Columnas desconocidas: precio.*Faltan columnas: costo_unitario/);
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
    const v = (await validar(csv)).body;
    assert.equal(v.summary.with_errors, 0, JSON.stringify(v.lines));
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
    // La misma posición ya tiene movimientos: una segunda carga no aplica.
    const otra = await cargar(`${CABECERA}\r\n${a},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(300)},1,1,`);
    assert.deepEqual([otra.status, otra.body.code], [422, 'CARGA_INVALIDA']);
    assert.match(otra.body.message, /ya tiene movimientos/);
    assert.deepEqual(await auditoria(), []);
  } finally {await ajuste('inventario.caducidad', {categorias_sin_caducidad: antes.categorias_sin_caducidad ?? []});}
});
