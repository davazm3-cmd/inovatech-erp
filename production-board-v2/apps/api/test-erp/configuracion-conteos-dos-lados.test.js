import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';
import {ROLES} from '../src/roles-propuestos.js';
import {personasConDosLados, POLITICA_CONTEOS, AJUSTAR_INVENTARIO} from '../../web/src/components/configuracion/conteosDosLados.js';

// AUD-111 (David, 2026-10-08; H-42) sobre PostgreSQL real con los roles de fábrica sembrados: Configuración › Roles avisa, sin
// bloquear, a quien reúne «Política de conteos» y «Ajustar inventario». El aviso se calcula en la interfaz con los roles y sus
// miembros que da /configuracion/roles (el mismo cálculo que aquí). También fija la matriz por rol de fábrica de compras y conteos.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = () => randomUUID().slice(0, 8);
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});
const rolesApi = async () => {
  const r = await http.get(S.admin, '/api/v1/configuracion/roles');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

test('AUD-111: matriz de fábrica de compras y conteos (quién compra, aprueba, recibe, ajusta y cambia la política de conteos)', async () => {
  // Solo los roles de fábrica (otras pruebas de la suite crean roles propios con estos permisos).
  const fabrica = new Set(Object.values(ROLES).map(r => r.label));
  const items = (await rolesApi()).items.filter(r => fabrica.has(r.label));
  assert.equal(items.length, fabrica.size);
  const ACCIONES = ['inventario.comprar', 'inventario.aprobar_compras', 'inventario.recibir', AJUSTAR_INVENTARIO, POLITICA_CONTEOS, 'inventario.costos'];
  const matriz = Object.fromEntries(ACCIONES.map(p => [p, items.filter(r => r.permisos.includes(p)).map(r => r.label).sort()]));
  assert.deepEqual(matriz, {
    'inventario.comprar': ['Administración del laboratorio', 'Almacén', 'Dirección'],
    'inventario.aprobar_compras': ['Administración del laboratorio', 'Dirección'],
    'inventario.recibir': ['Administración del laboratorio', 'Almacén', 'Dirección'],
    [AJUSTAR_INVENTARIO]: ['Administración del laboratorio', 'Almacén', 'Dirección'],
    [POLITICA_CONTEOS]: ['Administración del laboratorio', 'Dirección'],  // Dirección = todos los permisos de Administración (respuesta 42)
    'inventario.costos': ['Administración del laboratorio', 'Dirección', 'Pagos y costos'],  // Administración (David, 2026-12-18) y Dirección (2026-10-22, pendiente 2) traen Pagos y costos
  });
});

test('AUD-111: de fábrica, quien tiene Administración reúne los dos lados; Almacén (solo ajustar) no', async () => {
  const data = await rolesApi();
  const personas = personasConDosLados(data.items, data.directos);
  const admin = personas.find(p => p.user_id === USERS.admin);
  assert.deepEqual(admin?.origen, {politica: ['Administración del laboratorio'], ajustar: ['Administración del laboratorio']});
  assert.equal(personas.some(p => p.user_id === USERS.almacen), false, 'Almacén solo ajusta inventario');
  const conAdministracion = data.items.find(r => r.label === 'Administración del laboratorio').miembros.map(m => m.user_id);
  assert.ok(conAdministracion.every(id => personas.some(p => p.user_id === id)));
});

test('AUD-111: sumar por otro rol la política de conteos a quien ajusta inventario no se bloquea y pasa a la lista del aviso; al quitarlo, sale', async () => {
  const label = `Política de conteos · SINTÉTICO ${sufijo()}`;
  let r = await http.post(S.admin, '/api/v1/configuracion/roles', {label, permisos: [POLITICA_CONTEOS]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const roleId = r.body.role_id;
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, `Almacenista · SINTÉTICO ${sufijo()}`]);
  await owner.query("INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label='Almacén'", [lab, id]);
  assert.equal(personasConDosLados((await rolesApi()).items).some(p => p.user_id === id), false, 'solo ajustar: sin aviso');
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: roleId, miembro: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const con = personasConDosLados((await rolesApi()).items).find(p => p.user_id === id);
  assert.deepEqual(con?.origen, {politica: [label], ajustar: ['Almacén']});
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: roleId, miembro: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(personasConDosLados((await rolesApi()).items).some(p => p.user_id === id), false);
});

test('AUD-111: una concesión directa de la política de conteos a quien ajusta por Almacén también se avisa', async () => {
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, `Almacenista directo · SINTÉTICO ${sufijo()}`]);
  await owner.query("INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label='Almacén'", [lab, id]);
  assert.equal(personasConDosLados((await rolesApi()).items, (await rolesApi()).directos).some(p => p.user_id === id), false, 'solo ajustar: sin aviso');
  await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, id, POLITICA_CONTEOS]);
  const data = await rolesApi();
  assert.ok(data.directos.some(d => d.user_id === id && d.permisos.includes(POLITICA_CONTEOS)), 'el servidor informa la concesión directa');
  const con = personasConDosLados(data.items, data.directos).find(p => p.user_id === id);
  assert.deepEqual(con?.origen, {politica: ['concesión directa'], ajustar: ['Almacén']});
});
