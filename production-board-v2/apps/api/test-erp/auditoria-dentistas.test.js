import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';

// Auditoría 2026-12-15, módulo Dentistas: la cuenta propia sigue la regla de nombres y códigos repetidos de las clínicas, una
// referencia desactivada no bloquea la ficha, reactivar un contacto respeta el tope y el portal cuenta todas sus órdenes.
let app, http;
const S = {};
const lab = config.labId, D = '/api/v1/dentistas';
const sufijo = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const clinica = async (extra = {}) => ok(await http.post(S.recepcion, `${D}/clientes`, {nombre: `Clínica auditoría ${sufijo()} · SINTÉTICA`, codigo: `TST-${sufijo()}`, estado: 'prospecto',
  portal: {visibilidad: ['ordenes'], quien_crea: 'dentistas', quien_aprueba: 'laboratorio'}, ...extra}), 201).customer_id;
const ficha = async id => ok(await http.get(S.recepcion, `${D}/clientes/${id}`));

test('la cuenta propia de un doctor no repite el nombre ni el código de otro cliente, y sin cuenta no queda el doctor', async () => {
  const nombre = `Consultorio Único ${sufijo()} · SINTÉTICO`, codigo = `TST-${sufijo()}`;
  const id = await clinica({nombre, codigo});
  const doctor = `Dra. Repetida ${sufijo()} · SINTÉTICA`;
  const alta = cuenta => http.post(S.recepcion, `${D}/doctores`, {nombre: doctor, clinicas: [], cuenta_independiente: {estado: 'activo', ...cuenta}});
  assert.deepEqual([(await alta({nombre: nombre.toUpperCase().replace('Ú', 'U')})).body.code, (await alta({nombre: doctor, codigo})).body.code], ['NOMBRE_DUPLICADO', 'CODIGO_DUPLICADO']);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM dentists WHERE laboratory_id=$1 AND display_name=$2', [lab, doctor])).rows[0].n, 0);
  const d = ok(await alta({nombre: `Consultorio ${doctor}`}), 201);
  // Dejarla por una clínica y volver a ella: la misma cuenta, sin crear otra.
  const vinculo = (cliente_id, activo) => http.post(S.recepcion, `${D}/vinculos`, {cliente_id, dentista_id: d.dentist_id, activo});
  ok(await vinculo(d.customer_id, false)); ok(await vinculo(id, true)); ok(await vinculo(id, false)); ok(await vinculo(d.customer_id, true));
  assert.equal(ok(await http.get(S.recepcion, `${D}/doctores/${d.dentist_id}`)).vinculos.find(v => v.activo).cliente_id, d.customer_id);
  // La base se comparte con las pruebas de Captura, que toman el primer vínculo activo y necesitan una clínica: este no se queda.
  assert.equal(ok(await vinculo(d.customer_id, false)).cambio, true);
});

test('una zona que se desactivó después no impide corregir el resto de la ficha, pero no se puede asignar de nuevo', async () => {
  const zona = `aud-${sufijo().toLowerCase()}`;
  await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,active) VALUES($1,gen_random_uuid(),'zonas',$2,'Zona de prueba · SINTÉTICA',true)`, [lab, zona]);
  const con = await clinica({zona}), sin = await clinica();
  await owner.query(`UPDATE tech_catalog_items SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND catalog_key='zonas' AND code=$2`, [lab, zona]);
  const editar = async id => {
    const f = await ficha(id);
    return http.post(S.recepcion, `${D}/clientes/${id}`, {expected_revision: f.revision, nombre: f.nombre, codigo: f.codigo, telefono: '+52 00 0000 1234', canales: [], sede_id: f.site_id, zona});
  };
  ok(await editar(con));
  assert.equal((await ficha(con)).zone_code, zona);
  assert.equal((await editar(sin)).status, 422);
});

test('reactivar un contacto respeta el máximo de 50 activos', async () => {
  const id = await clinica();
  const nuevo = nombre => http.post(S.recepcion, `${D}/clientes/${id}/contactos`, {nombre});
  const primero = ok(await nuevo('Contacto 0 · SINTÉTICO'), 201).contact_id;
  const cambiar = (activo, expected_revision) => http.post(S.recepcion, `${D}/clientes/${id}/contactos/${primero}`, {nombre: 'Contacto 0 · SINTÉTICO', es_facturacion: false, es_principal: false, activo, expected_revision});
  ok(await cambiar(false, '1'));
  for (let i = 1; i <= 50; i++) ok(await nuevo(`Contacto ${i} · SINTÉTICO`), 201);
  assert.equal((await nuevo('Uno más · SINTÉTICO')).body.code, 'LIMITE_CONTACTOS');
  assert.equal((await cambiar(true, '2')).body.code, 'LIMITE_CONTACTOS');
});

test('portal de la clínica: los conteos por estado salen del servidor y son de todas sus órdenes', async () => {
  const id = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-002'", [lab])).rows[0].customer_id;
  const p = ok(await http.get(S.direccion, `${D}/clientes/${id}/portal`));
  const contados = {};
  for (const o of p.ordenes) contados[o.estado_externo] = (contados[o.estado_externo] ?? 0) + 1;
  assert.ok(p.ordenes.length > 0 && p.ve.ordenes && p.ve.historial);
  assert.deepEqual([p.conteos.por_estado, p.conteos.total, p.ordenes_recortadas], [contados, p.ordenes.length, false]);
  assert.equal(p.conteos.correcciones, p.ordenes.filter(o => o.requiere_correccion).length);
  assert.ok(p.ordenes.every(o => !('recibida' in o)));
});

test('el nombre de un doctor no se repite al darlo de alta ni al cambiarlo, sin contar acentos ni mayúsculas', async () => {
  const marca = sufijo(), cl = await clinica();
  const alta = nombre => http.post(S.recepcion, '/api/v1/dentistas/doctores', {nombre, clinicas: [cl]});
  const uno = await alta(`Dra. Inés Nuñez ${marca} · SINTÉTICA`), dos = await alta(`Dr. Otro ${marca} · SINTÉTICO`);
  assert.deepEqual([uno.status, dos.status], [201, 201], JSON.stringify([uno.body, dos.body]));
  const repetido = await alta(`DRA. INES NUNEZ ${marca} · sintetica`);
  assert.deepEqual([repetido.status, repetido.body.code], [409, 'NOMBRE_DUPLICADO'], JSON.stringify(repetido.body));
  const editar = (id, expected_revision, nombre) => http.post(S.recepcion, `/api/v1/dentistas/doctores/${id}`, {expected_revision, nombre});
  const choca = await editar(dos.body.dentist_id, '1', `Dra. Ines Nuñez ${marca} · SINTÉTICA`);
  assert.deepEqual([choca.status, choca.body.code], [409, 'NOMBRE_DUPLICADO'], JSON.stringify(choca.body));
  const propio = await editar(uno.body.dentist_id, '1', `Dra. Inés Núñez ${marca} · SINTÉTICA`);
  assert.equal(propio.status, 200, 'corregir el acento del propio nombre no choca consigo mismo');
  // A la vez: solo una de las dos altas entra.
  const par = await Promise.all([1, 2].map(() => alta(`Dr. Simultáneo ${marca} · SINTÉTICO`)));
  assert.deepEqual(par.map(r => r.status).sort(), [201, 409]);
});
