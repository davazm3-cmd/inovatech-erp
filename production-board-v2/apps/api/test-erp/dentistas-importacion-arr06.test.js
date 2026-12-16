import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, nuevaApp, cliente, sesion} from './helpers.js';
import {hoja} from '../../../tests/soporte/xlsx-sinteticos.mjs';
import {crearZip} from '../src/dominio/xlsx-seguro.js';

// ARR-06 (docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md §2): importar dentistas desde Excel. Archivos y datos SINTÉTICOS.
let app, http, S = {};
const lab = config.labId;
const U = '/api/v1/dentistas/doctores/importacion';
const sufijo = randomUUID().slice(0, 6);
const b64 = b => Buffer.from(b).toString('base64');
const cuerpo = (nombre, buf) => ({file_name: nombre, contenido_base64: b64(buf)});
const ENC = ['Nombre del dentista *', 'Clínica', 'Código', 'Especialidad', 'Teléfono', 'Correo', 'Canal preferido'];
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
// Libro con la hoja «Dentistas» (el de soporte trae «Clientes»).
const libroD = (filas, {nombreHoja = 'Dentistas'} = {}) => {
  return crearZip([
    ['[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${nombreHoja}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', hoja(filas)],
  ].map(([nombre, datos]) => ({nombre, datos})));
};
const dentistas = async () => Number((await owner.query('SELECT count(*)::int AS n FROM dentists WHERE laboratory_id=$1', [lab])).rows[0].n);
const clientesN = async () => Number((await owner.query('SELECT count(*)::int AS n FROM customers WHERE laboratory_id=$1', [lab])).rows[0].n);
const bitacora = async accion => (await owner.query('SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action=$2 ORDER BY occurred_at DESC LIMIT 1', [lab, accion])).rows[0]?.data;
const nom = n => `Dentista sintético ${sufijo}${n}`;
let clinicaA, clinicaB;
async function altaClinica(nombre) {
  const r = await http.post(S.recepcion, '/api/v1/dentistas/clientes', {nombre, estado: 'prospecto', canales: ['email'], dentistas: [],
    portal: {visibilidad: ['ordenes'], quien_crea: 'dentistas', quien_aprueba: 'laboratorio'}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

before(async () => {
  app = await nuevaApp({dispatcher: false}); http = cliente(app);
  for (const u of ['admin', 'recepcion', 'lectura']) S[u] = await sesion(u);
  for (const [k, n] of [['A', `Clínica ARR06 ${sufijo} Norte`], ['B', `Clínica ARR06 ${sufijo} Sur`]]) {
    const r = await altaClinica(n);
    if (k === 'A') clinicaA = {id: r.customer_id, n}; else clinicaB = {id: r.customer_id, n};
  }
});
after(async () => {await app?.close(); await owner.end();});

async function independientes(valor) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/clientes.independientes')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/clientes.independientes', {expected_revision: cur.revision, payload: {...cur.payload, permitir_independientes: valor}, reason: 'ARR-06 prueba SINTÉTICA'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur.payload;
}

test('sin permiso da 403 en plantilla, validación y carga; sin sesión 401', async () => {
  const b = cuerpo('d.xlsx', libroD([ENC, [nom(0)]]));
  assert.equal((await http.get(S.lectura, `${U}/plantilla`)).status, 403);
  assert.equal((await http.post(S.lectura, `${U}/validacion`, b)).status, 403);
  assert.equal((await http.post(S.lectura, U, b)).status, 403);
  assert.equal((await app.inject({url: `${U}/plantilla`})).statusCode, 401);
});

test('la plantilla se descarga como .xlsx, con la obligatoria marcada, y pasa su propio filtro', async () => {
  const r = await app.inject({url: `${U}/plantilla`, headers: {cookie: `innovatech_session=${S.recepcion.token}`}});
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['content-type'], /spreadsheetml\.sheet/);
  assert.match(r.headers['content-disposition'], /plantilla-dentistas\.xlsx/);
  assert.equal(r.rawPayload.subarray(0, 4).toString('latin1'), 'PK\x03\x04');
  const v = await http.post(S.recepcion, `${U}/validacion`, cuerpo('plantilla-dentistas.xlsx', r.rawPayload));
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.match(v.body.general_errors.join(), /no tiene dentistas/);
});

test('formato del ejemplo (encabezado en el renglón 1, dos EJEMPLO y tres reales): valida y carga; un vínculo por dentista; independiente con cuenta activa', async () => {
  const filas = [ENC,
    ['EJEMPLO Dr. Uno', clinicaA.n, '', 'General', '', '', ''],
    ['Ejemplo Dra. Dos', '', '', '', '', '', ''],
    [nom(1), clinicaA.n.toUpperCase(), `ARR-${sufijo}1`, 'implantología', '55 0000 0001', `d1${sufijo}@example.invalid`, 'whatsapp'],
    [nom(2), clinicaB.n, '', 'Ortodoncia', '', '', 'Correo'],
    [nom(3), '', `ARR-${sufijo}3`, '', '', '', 'App']];
  const antes = {d: await dentistas(), c: await clientesN()};
  const v = await http.post(S.recepcion, `${U}/validacion`, cuerpo('ejemplo.xlsx', libroD(filas)));
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual(v.body.summary, {lines: 3, ok: 3, with_errors: 0});
  const ej = v.body.lines.filter(l => l.ejemplo);
  assert.equal(ej.length, 2);
  assert.ok(ej.every(l => l.warnings.includes('Renglón de ejemplo: no se importa') && !l.errors.length));
  assert.equal(await dentistas(), antes.d, 'la vista previa no tiene efectos');
  const r = await http.post(S.recepcion, U, cuerpo('ejemplo.xlsx', libroD(filas)));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.creados, '3');
  assert.equal(await dentistas(), antes.d + 3);
  const d1 = (await owner.query(`SELECT d.id,p.code,p.specialty,p.phone,p.preferred_channel,p.classification,
      (SELECT count(*)::int FROM customer_dentists l WHERE (l.laboratory_id,l.dentist_id)=(d.laboratory_id,d.id) AND l.active) AS vinculos
    FROM dentists d JOIN dentist_profiles p ON (p.laboratory_id,p.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 AND d.display_name=$2`, [lab, nom(1)])).rows[0];
  assert.equal(d1.vinculos, 1);
  assert.equal(d1.specialty, 'implantologia');
  assert.equal(d1.preferred_channel, 'whatsapp');
  assert.equal(d1.classification, null);
  const ind = (await owner.query(`SELECT cu.kind,cp.status,cu.display_name FROM dentists d JOIN customer_dentists l ON (l.laboratory_id,l.dentist_id)=(d.laboratory_id,d.id)
    JOIN customers cu ON (cu.laboratory_id,cu.id)=(l.laboratory_id,l.customer_id) JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE d.laboratory_id=$1 AND d.display_name=$2`, [lab, nom(3)])).rows;
  assert.deepEqual(ind, [{kind: 'independent_dentist', status: 'activo', display_name: nom(3)}]);
  assert.equal(await clientesN(), antes.c + 1, 'solo el independiente crea cliente');
  const a = await bitacora('dentista_creado');
  assert.equal(a.via, 'importacion');
  assert.ok(a.fila);
  assert.equal((await bitacora('importacion_dentistas')).creados, '3');
});

test('encabezado en el renglón 2 también se acepta', async () => {
  const r = await http.post(S.recepcion, `${U}/validacion`, cuerpo('t.xlsx', libroD([['Título de ejemplo'], ENC, [nom(40), clinicaA.n]])));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.summary, {lines: 1, ok: 1, with_errors: 0});
});

test('solo renglones de ejemplo es error general', async () => {
  const r = await http.post(S.recepcion, `${U}/validacion`, cuerpo('e.xlsx', libroD([ENC, ['EJEMPLO uno'], ['ejemplo dos']])));
  assert.match(r.body.general_errors.join(), /solo renglones de ejemplo/);
  assert.equal((await http.post(S.recepcion, U, cuerpo('e.xlsx', libroD([ENC, ['EJEMPLO uno']])))).status, 422);
});

test('clínica inexistente da error en su renglón y la carga no aplica nada', async () => {
  const antes = await dentistas();
  const filas = [ENC, [nom(11), clinicaA.n], [nom(12), 'Clínica que no existe'], [nom(13), clinicaB.n]];
  const v = await http.post(S.recepcion, `${U}/validacion`, cuerpo('c.xlsx', libroD(filas)));
  assert.deepEqual(v.body.summary, {lines: 3, ok: 2, with_errors: 1});
  assert.match(v.body.lines[1].errors.join(), /no existe/);
  const r = await http.post(S.recepcion, U, cuerpo('c.xlsx', libroD(filas)));
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'CARGA_INVALIDA');
  assert.equal(await dentistas(), antes);
  // La ambigüedad de nombre de clínica no se puede armar por la API (altaClinica ya da NOMBRE_DUPLICADO), así que no se prueba aquí.
});

test('DP30: un renglón con varias clínicas (; o ,) da error y la carga no aplica nada', async () => {
  const antes = {d: await dentistas(), c: await clientesN()};
  const TEXTO = 'Un dentista pide por una sola clínica (o es independiente); este renglón trae varias. Deja una.';
  const filas = [ENC, [nom(71), clinicaA.n], [nom(72), `${clinicaA.n}; ${clinicaB.n}`], [nom(73), `${clinicaA.n}, ${clinicaB.n}`]];
  const v = await http.post(S.recepcion, `${U}/validacion`, cuerpo('m.xlsx', libroD(filas)));
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual(v.body.summary, {lines: 3, ok: 1, with_errors: 2});
  assert.deepEqual(v.body.lines[1].errors, [TEXTO]);
  assert.deepEqual(v.body.lines[2].errors, [TEXTO]);
  const r = await http.post(S.recepcion, U, cuerpo('m.xlsx', libroD(filas)));
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'CARGA_INVALIDA');
  assert.deepEqual({d: await dentistas(), c: await clientesN()}, antes);
});

test('con independientes apagados, el renglón sin clínica da error', async () => {
  const previo = await independientes(false);
  try {
    const antes = await dentistas();
    const v = await http.post(S.recepcion, `${U}/validacion`, cuerpo('i.xlsx', libroD([ENC, [nom(21)], [nom(22), clinicaA.n]])));
    assert.deepEqual(v.body.summary, {lines: 2, ok: 1, with_errors: 1});
    assert.match(v.body.lines[0].errors.join(), /no da de alta dentistas independientes/);
    assert.equal((await http.post(S.recepcion, U, cuerpo('i.xlsx', libroD([ENC, [nom(21)]])))).status, 422);
    assert.equal(await dentistas(), antes);
  } finally {
    const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/clientes.independientes')).body;
    await http.post(S.admin, '/api/v1/configuracion/ajustes/clientes.independientes', {expected_revision: cur.revision, payload: previo, reason: 'ARR-06 restauración SINTÉTICA'});
  }
});

test('código y nombre repetidos (en el archivo y contra lo existente) dan error', async () => {
  const exist = (await owner.query('SELECT d.display_name,p.code FROM dentists d JOIN dentist_profiles p ON (p.laboratory_id,p.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 AND p.code IS NOT NULL LIMIT 1', [lab])).rows[0];
  const v = await http.post(S.recepcion, `${U}/validacion`, cuerpo('r.xlsx', libroD([ENC,
    [nom(31), clinicaA.n, `DUP-${sufijo}`], [nom(32), clinicaA.n, `DUP-${sufijo}`], [nom(33), clinicaA.n], [nom(33).toUpperCase(), clinicaA.n],
    [`${exist.display_name}`, clinicaA.n], [nom(34), clinicaA.n, exist.code]])));
  const l = Object.fromEntries(v.body.lines.map(x => [x.line, x.errors.join()]));
  assert.equal(l[2], '');
  assert.match(l[3], /código .* se repite en el archivo/);
  assert.equal(l[4], '');
  assert.match(l[5], /nombre .* se repite en el archivo/);
  assert.match(l[6], /Ya existe un dentista/);
  assert.match(l[7], /ya existe/);
});

test('especialidad y canal inválidos dan error', async () => {
  const v = await http.post(S.recepcion, `${U}/validacion`, cuerpo('v.xlsx', libroD([ENC, [nom(51), clinicaA.n, '', 'Cirugía'], [nom(52), clinicaA.n, '', '', '', '', 'Paloma']])));
  assert.match(v.body.lines[0].errors.join(), /Especialidad/);
  assert.match(v.body.lines[1].errors.join(), /Canal preferido/);
});

test('un .xlsm o un archivo con fórmula se rechaza con 422 ARCHIVO_RECHAZADO y no crea nada', async () => {
  const antes = await dentistas();
  const buenas = libroD([ENC, [nom(61), clinicaA.n]]);
  const conFormula = libroD([ENC, [{f: '1+1'}]]);
  for (const [nombre, buf] of [['d.xlsm', buenas], ['formula.xlsx', conFormula]]) {
    for (const url of [`${U}/validacion`, U]) {
      const r = await http.post(S.recepcion, url, cuerpo(nombre, buf));
      assert.equal(r.status, 422, `${nombre} ${url}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.code, 'ARCHIVO_RECHAZADO');
    }
  }
  assert.ok(await bitacora('importacion_rechazada'));
  assert.equal(await dentistas(), antes);
});

test('auditoría 2026-12-15: el dentista independiente no puede repetir el nombre de un cliente, porque nace con su cuenta', async () => {
  await altaClinica(nom('Cuenta'));
  const v = await http.post(S.recepcion, `${U}/validacion`, cuerpo('repetido.xlsx', libroD([ENC, [nom('Cuenta'), '', '', '', '', '', '']])));
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.match(v.body.lines[0].errors.join(), /Ya existe un cliente con el nombre/);
});
