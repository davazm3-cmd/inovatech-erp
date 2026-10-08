import assert from 'node:assert/strict';
import { test } from 'node:test';
import { origenDosLados, personasConDosLados, textoOrigen, DIRECTO, POLITICA_CONTEOS, AJUSTAR_INVENTARIO } from '../apps/web/src/components/configuracion/conteosDosLados.js';
import { ROLES } from '../apps/api/src/roles-propuestos.js';

// AUD-111 (David, 2026-10-08; H-42): Configuración › Roles y Usuarios avisan, sin bloquear, a quien reúne «Política de conteos» y
// «Ajustar inventario», por roles o por concesión directa. Sin base de datos: catálogo de roles SINTÉTICO.
const R = (id, label, permisos, miembros = []) => ({ id, label, permisos, miembros });
const ana = { user_id: 'u-ana', display_name: 'Ana · SINTÉTICO' };
const beto = { user_id: 'u-beto', display_name: 'Beto · SINTÉTICO' };
const caro = { user_id: 'u-caro', display_name: 'Caro · SINTÉTICO' };
const roles = [
  R('r-adm', 'Administración · EJEMPLO', [POLITICA_CONTEOS, AJUSTAR_INVENTARIO, 'inventario.leer'], [ana]),
  R('r-alm', 'Almacén · EJEMPLO', [AJUSTAR_INVENTARIO, 'inventario.recibir'], [beto, caro]),
  R('r-pol', 'Política · EJEMPLO', [POLITICA_CONTEOS], [caro]),
  R('r-lec', 'Lectura · EJEMPLO', ['inventario.leer'], [ana, beto]),
];

test('AUD-111: un rol con los dos permisos los reúne; dos roles que suman uno cada uno también', () => {
  assert.deepEqual(origenDosLados(['r-adm'], roles), { politica: ['Administración · EJEMPLO'], ajustar: ['Administración · EJEMPLO'] });
  assert.deepEqual(origenDosLados(['r-alm', 'r-pol'], roles), { politica: ['Política · EJEMPLO'], ajustar: ['Almacén · EJEMPLO'] });
});

test('AUD-111, negativos: con uno solo de los dos permisos, o ninguno, no hay aviso', () => {
  assert.equal(origenDosLados(['r-alm'], roles), null, 'solo ajustar inventario');
  assert.equal(origenDosLados(['r-pol'], roles), null, 'solo política de conteos');
  assert.equal(origenDosLados(['r-lec'], roles), null);
  assert.equal(origenDosLados([], roles), null);
  assert.equal(origenDosLados(['r-inexistente'], roles), null);
});

test('AUD-111: la concesión directa cuenta igual que un rol (y sola no basta si falta el otro lado)', () => {
  assert.deepEqual(origenDosLados(['r-alm'], roles, [POLITICA_CONTEOS]), { politica: [DIRECTO], ajustar: ['Almacén · EJEMPLO'] });
  assert.deepEqual(origenDosLados([], roles, [POLITICA_CONTEOS, AJUSTAR_INVENTARIO]), { politica: [DIRECTO], ajustar: [DIRECTO] });
  assert.equal(origenDosLados(['r-lec'], roles, [AJUSTAR_INVENTARIO]), null);
});

test('AUD-111: personas con los dos lados a partir de los miembros de cada rol y de las concesiones directas, por nombre', () => {
  assert.deepEqual(personasConDosLados(roles).map((p) => p.display_name), ['Ana · SINTÉTICO', 'Caro · SINTÉTICO']);
  const conDirecta = personasConDosLados(roles, [{ ...beto, permisos: [POLITICA_CONTEOS] }, { user_id: 'u-dora', display_name: 'Dora · SINTÉTICO', permisos: [AJUSTAR_INVENTARIO] }]);
  assert.deepEqual(conDirecta.map((p) => p.display_name), ['Ana · SINTÉTICO', 'Beto · SINTÉTICO', 'Caro · SINTÉTICO'], 'Dora solo ajusta: sin aviso');
  assert.equal(textoOrigen(conDirecta[1].origen), `política de conteos por ${DIRECTO}; ajustar inventario por Almacén · EJEMPLO`);
  assert.deepEqual(personasConDosLados(roles, undefined).length, 2, 'sin concesiones informadas, solo roles');
  assert.deepEqual(personasConDosLados([R('r-x', 'X', [AJUSTAR_INVENTARIO], [ana])]), []);
});

test('AUD-111: de los roles propuestos con lista fija, ninguno reúne los dos lados (Administración, que los reúne, se prueba con la base)', () => {
  const fijos = Object.values(ROLES).filter((r) => r.permisos).map((r, i) => R(`r${i}`, r.label, r.permisos, [{ user_id: `u${i}`, display_name: r.label }]));
  assert.deepEqual(personasConDosLados(fijos), []);
  assert.deepEqual(fijos.filter((r) => r.permisos.includes(AJUSTAR_INVENTARIO)).map((r) => r.label), ['Almacén']);
  assert.deepEqual(fijos.filter((r) => r.permisos.includes(POLITICA_CONTEOS)).map((r) => r.label), []);
});
