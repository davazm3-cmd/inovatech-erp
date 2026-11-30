import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';
import {celda} from '../src/modulos/inventarios/exportaciones.js';

// Exportaciones CSV de Inventarios (C11.15) y saldo por posición a una fecha (C11.03), sobre PostgreSQL real.
let app, http;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['almacen', 'tecnico', 'recepcion', 'direccion', 'admin']) S[u] = await sesion(u);
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});
const CON_PAGOS = ['almacen', 'direccion'];

// Descarga con los encabezados de la respuesta; `filas` es el CSV interpretado (comillas dobles, CRLF).
async function descargar(s, url) {
  const r = await app.inject({url, headers: {cookie: `innovatech_session=${s.token}`, origin: config.origin}});
  const out = {status: r.statusCode, type: r.headers['content-type'], disposition: r.headers['content-disposition'], texto: r.body};
  if (r.statusCode === 200) out.filas = csv(r.body);
  return out;
}
function csv(texto) {
  assert.ok(texto.startsWith('\uFEFF'), 'UTF-8 con BOM');
  const filas = [];
  let fila = [], campo = '', comillas = false;
  const s = texto.slice(1);
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (comillas) {
      if (ch === '"' && s[i + 1] === '"') {campo += '"'; i++;} else if (ch === '"') comillas = false; else campo += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === ',') {fila.push(campo); campo = '';} else if (ch === '\r' && s[i + 1] === '\n') {fila.push(campo); filas.push(fila); fila = []; campo = ''; i++;} else campo += ch;
  }
  assert.equal(campo + fila.join(''), '', 'termina en CRLF');
  return filas;
}
const objetos = filas => filas.slice(1).map(f => Object.fromEntries(filas[0].map((h, i) => [h, f[i]])));
const hoyMas = async d => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $2)::date+$1::int)::text AS d", [d, config.laboratoryTimezone])).rows[0].d;

// Artículo nuevo (con costo de referencia) y un lote con movimientos fechados en días anteriores: +10 (día −4, 10:00),
// −4 (día −3, 12:00), +5 (día −2, 23:59:30) y +2 (día −1, 00:00:30), hora del laboratorio. Fixture del propietario: la
// aplicación nunca registra movimientos con fecha pasada, pero así se comprueba el corte del día. Va a nombre de
// Administración: el ajuste no tiene documento, y la prueba del kardex exige que ningún ajuste de Almacén quede sin él.
let art, lote;
async function historia() {
  if (art) return;
  const r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: `EXP-${sufijo}`, name: `Artículo exportable ${sufijo} · SINTÉTICO`, unit: 'unidad',
    reference_cost: '12.5'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  art = r.body.sku_id;
  lote = randomUUID();
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,current_date+400)", [lab, lote, art, `LEXP-${sufijo}`]);
    for (const [dia, hora, tipo, q] of [[-4, '10:00', 'recepcion', 10], [-3, '12:00', 'ajuste', -4], [-2, '23:59:30', 'recepcion', 5], [-1, '00:00:30', 'recepcion', 2]]) {
      await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,'unidad',$8,'historia de prueba (exportaciones)',((($9::date+$10::time)::timestamp) AT TIME ZONE $11))`,
      [lab, randomUUID(), art, lote, PRINCIPAL, tipo, q, USERS.admin, await hoyMas(dia), hora, config.laboratoryTimezone]);
    }
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
}

test('celdas: los números (también negativos) se exportan tal cual; un texto que parece fórmula se neutraliza', () => {
  assert.equal(celda('-15.0000'), '-15.0000');
  assert.equal(celda('125.00'), '125.00');
  assert.equal(celda('=SUMA(A1:A9)'), "'=SUMA(A1:A9)");
  assert.equal(celda('-x'), "'-x");
  assert.equal(celda('+52 55 0000'), "'+52 55 0000");
  assert.equal(celda('@cmd'), "'@cmd");
  assert.equal(celda('Lote "A", caja 2'), '"Lote ""A"", caja 2"');
  assert.equal(celda(null), '');
});

test('saldo a una fecha: suma del libro al cierre de cada día del laboratorio, con el corte a medianoche local', async () => {
  await historia();
  const saldo = async d => {
    const r = await http.get(S.tecnico, `/api/v1/inventario/saldos?fecha=${await hoyMas(d)}&sku_id=${art}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  assert.equal((await saldo(-5)).total, 0, 'antes de la primera entrada no hay posición');
  for (const [d, q] of [[-4, '10.0000'], [-3, '6.0000'], [-2, '11.0000'], [-1, '13.0000'], [0, '13.0000']]) {
    const s = await saldo(d);
    assert.deepEqual([s.total, s.items[0].on_hand, s.items[0].lot.id, s.items[0].warehouse.id], [1, q, lote, PRINCIPAL], `día ${d}`);
  }
  const ex = (await http.get(S.tecnico, `/api/v1/inventario/existencias?sku_id=${art}`)).body.items;
  assert.deepEqual(ex.map(i => i.on_hand), ['13.0000'], 'hoy coincide con la existencia vigente');
  // Las 23:59:30 del día −2 son de ese día; las 00:00:30 del día −1, del siguiente.
  const s2 = await saldo(-2);
  assert.equal(new Date(s2.items[0].last_movement_at).toLocaleString('sv-SE', {timeZone: config.laboratoryTimezone}).slice(11), '23:59:30');
  assert.equal(s2.cut_at, (await owner.query(`SELECT to_char((($1::date+1)::timestamp AT TIME ZONE $2) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS t`,
    [await hoyMas(-2), config.laboratoryTimezone])).rows[0].t);
  // Validación, permisos y cursor ligado a sus filtros.
  assert.equal((await http.get(S.tecnico, `/api/v1/inventario/saldos?fecha=${await hoyMas(1)}`)).body.code, 'DATOS_INVALIDOS', 'no hay saldos futuros');
  assert.equal((await http.get(S.tecnico, '/api/v1/inventario/saldos')).status, 400);
  assert.equal((await http.get(S.recepcion, `/api/v1/inventario/saldos?fecha=${await hoyMas(0)}`)).status, 403);
  const p1 = (await http.get(S.tecnico, `/api/v1/inventario/saldos?fecha=${await hoyMas(0)}&limit=2`)).body;
  assert.ok(p1.next_cursor && p1.total > 2);
  const p2 = (await http.get(S.tecnico, `/api/v1/inventario/saldos?fecha=${await hoyMas(0)}&limit=2&cursor=${p1.next_cursor}`)).body;
  assert.ok(p2.items.length > 0 && p2.items.every(i => !p1.items.some(j => j.lot.id === i.lot.id && j.warehouse.id === i.warehouse.id)));
  assert.equal((await http.get(S.tecnico, `/api/v1/inventario/saldos?fecha=${await hoyMas(-1)}&limit=2&cursor=${p1.next_cursor}`)).body.code, 'CURSOR_INCOMPATIBLE');
  // CSV del saldo a una fecha.
  const csvSaldo = await descargar(S.tecnico, `/api/v1/inventario/saldos.csv?fecha=${await hoyMas(-3)}&sku_id=${art}`);
  assert.equal(csvSaldo.status, 200);
  assert.match(csvSaldo.disposition, new RegExp(`saldos-al-${await hoyMas(-3)}\\.csv`));
  assert.deepEqual(objetos(csvSaldo.filas).map(f => [f['Lote'], f['Existencia'], f['Último movimiento'].slice(11)]), [[`LEXP-${sufijo}`, '6.0000', '12:00']]);
});

test('kardex CSV: orden cronológico, cantidades con signo, filtros de la pestaña y costo congelado solo con inventario.costos', async () => {
  await historia();
  const sinCostos = await descargar(S.tecnico, `/api/v1/inventario/kardex.csv?sku_id=${art}`);
  assert.equal(sinCostos.status, 200);
  assert.match(sinCostos.type, /^text\/csv; charset=utf-8/);
  assert.match(sinCostos.disposition, /attachment; filename="kardex-\d{4}-\d{2}-\d{2}\.csv"/);
  assert.ok(!sinCostos.filas[0].includes('Costo unitario'), 'sin inventario.costos no hay costos');
  const filas = objetos(sinCostos.filas);
  assert.deepEqual(filas.map(f => [f['Tipo'], f['Cantidad'], f['Fecha y hora'].slice(11)]),
    [['Recepción', '10.0000', '10:00'], ['Ajuste', '-4.0000', '12:00'], ['Recepción', '5.0000', '23:59'], ['Recepción', '2.0000', '00:00']]);
  assert.equal(filas[1]['Fecha y hora'].slice(0, 10), await hoyMas(-3));
  // Con costos: el costo congelado de cada movimiento (promedio ponderado de la semilla) y su importe.
  const conCostos = objetos((await descargar(S.almacen, `/api/v1/inventario/kardex.csv?sku_id=${art}&dia_desde=${await hoyMas(-3)}`)).filas);
  assert.equal(conCostos.length, 3, 'filtro de días');
  for (const f of conCostos) {
    assert.equal(f['Método de costeo'], 'Promedio ponderado');
    assert.ok(Number(f['Costo unitario']) > 0, JSON.stringify(f));
    assert.equal(f['Importe'], (Math.round(Number(f['Cantidad']) * Number(f['Costo unitario']) * 100) / 100).toFixed(2));
  }
  const congelados = (await owner.query(`SELECT s.cost_promedio::text AS c FROM inventory_movement_cost_snapshots s JOIN stock_movements m ON (m.laboratory_id,m.id)=(s.laboratory_id,s.movement_id)
    WHERE s.laboratory_id=$1 AND m.lot_id=$2 ORDER BY m.created_at OFFSET 1`, [lab, lote])).rows.map(r => r.c);
  assert.deepEqual(conCostos.map(f => f['Costo unitario']), congelados);
  // Rango invertido, permisos.
  assert.equal((await descargar(S.tecnico, `/api/v1/inventario/kardex.csv?dia_desde=${await hoyMas(0)}&dia_hasta=${await hoyMas(-1)}`)).status, 400);
  assert.equal((await descargar(S.recepcion, '/api/v1/inventario/kardex.csv')).status, 403);
});

test('existencias y valor CSV: mismas filas que la pestaña; valor solo con inventario.costos y método de costeo', async () => {
  await historia();
  const ex = await descargar(S.tecnico, `/api/v1/inventario/existencias.csv?sku_id=${art}`);
  assert.equal(ex.status, 200);
  assert.deepEqual(objetos(ex.filas).map(f => [f['Código'], f['Lote'], f['Estado'], f['Existencia'], f['Libre']]),
    [[`EXP-${sufijo}`, `LEXP-${sufijo}`, 'Disponible', '13.0000', '13.0000']]);
  assert.ok(!ex.filas[0].includes('Valor'));
  // Todas las existencias: tantas filas como posiciones informa la pestaña.
  const todas = await descargar(S.almacen, '/api/v1/inventario/existencias.csv');
  const total = (await http.get(S.almacen, '/api/v1/inventario/existencias?limit=1')).body.total;
  assert.equal(todas.filas.length - 1, total);
  assert.ok(todas.filas[0].includes('Valor') && todas.filas[0].includes('Procedencia del costo'));
  assert.equal((await descargar(S.recepcion, '/api/v1/inventario/existencias.csv')).status, 403);
  // Valor por artículo: las mismas cifras que Valor inventario, más lo que sigue en custodia de producción.
  const v = await descargar(S.almacen, '/api/v1/inventario/valor.csv');
  assert.equal(v.status, 200);
  const json = (await http.get(S.almacen, '/api/v1/inventario/valor?orden=codigo')).body;
  const filas = objetos(v.filas);
  assert.deepEqual(filas.map(f => [f['Código'], f['Existencia en almacén'], f['Valor en almacén']]),
    json.by_article.map(a => [a.code, a.existencia, a.valor ?? '']));
  // Cada artículo redondea su valor en custodia a centavos: la suma difiere del total a lo más un centavo por artículo.
  const conCustodia = filas.filter(f => Number(f['En custodia de producción']) > 0);
  const centavos = conCustodia.reduce((a, f) => a + Math.round(Number(f['Valor en custodia'] || 0) * 100), 0);
  assert.ok(conCustodia.length > 0, 'la semilla tiene material en custodia');
  assert.ok(Math.abs(centavos - Math.round(Number(json.totals.en_custodia.valor) * 100)) <= conCustodia.length, 'la custodia por artículo suma el total en proceso');
  assert.equal(filas.find(f => f['Código'] === `EXP-${sufijo}`)['Valor en almacén'], json.by_article.find(a => a.code === `EXP-${sufijo}`).valor);
  assert.equal((await descargar(S.tecnico, '/api/v1/inventario/valor.csv')).status, 403, 'sin inventario.costos');
});
