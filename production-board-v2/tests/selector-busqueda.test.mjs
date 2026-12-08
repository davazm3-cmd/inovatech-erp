import test from 'node:test';
import assert from 'node:assert/strict';
import {compararDentistas, sinTituloProfesional, alternarId, conRetardo, consultaLimpia, guardaDeSecuencia, opcionesConSeleccion, RETARDO_BUSQUEDA_MS, LIMITE_BUSQUEDA} from '../apps/web/src/components/shared/selector-busqueda.mjs';

test('ARR-06 · la consulta se limpia y el vacío pide la primera página', () => {
  assert.equal(consultaLimpia('  Ana   López '), 'Ana López');
  assert.equal(consultaLimpia(''), '');
  assert.equal(consultaLimpia(null), '');
  assert.ok(RETARDO_BUSQUEDA_MS >= 150 && RETARDO_BUSQUEDA_MS <= 500);
  assert.ok(LIMITE_BUSQUEDA >= 20 && LIMITE_BUSQUEDA <= 50);
});

test('ARR-06 · el retardo ejecuta solo la última llamada y se puede cancelar', () => {
  const cola = new Map(); let n = 0;
  const setTimer = (fn) => { cola.set(++n, fn); return n; };
  const clearTimer = (id) => cola.delete(id);
  const vistas = [];
  const buscar = conRetardo((q) => vistas.push(q), 250, {setTimer, clearTimer});
  buscar('a'); buscar('an'); buscar('ana');
  assert.equal(cola.size, 1);
  for (const fn of [...cola.values()]) fn();
  cola.clear();
  assert.deepEqual(vistas, ['ana']);
  buscar('x'); buscar.cancelar();
  assert.equal(cola.size, 0);
});

test('ARR-06 · lo elegido va primero y no se duplica con los resultados', () => {
  const a = {id: 'a'}, b = {id: 'b'}, c = {id: 'c'};
  assert.deepEqual(opcionesConSeleccion([b, c], [a]), [a, b, c]);
  assert.deepEqual(opcionesConSeleccion([a, b], [b]), [b, a]);
  assert.deepEqual(opcionesConSeleccion([a], [undefined]), [a]);
  assert.deepEqual(opcionesConSeleccion([{k: 1}, {k: 2}], [{k: 2}], (x) => x.k), [{k: 2}, {k: 1}]);
});

test('ARR-06 · una respuesta vieja no pinta resultados', () => {
  const g = guardaDeSecuencia();
  const primera = g.nueva(), segunda = g.nueva();
  assert.equal(g.vigente(primera), false);
  assert.equal(g.vigente(segunda), true);
});

test('ARR-06 · alternar un id lo agrega o lo quita sin mutar', () => {
  const base = ['a', 'b'];
  assert.deepEqual(alternarId(base, 'c'), ['a', 'b', 'c']);
  assert.deepEqual(alternarId(base, 'a'), ['b']);
  assert.deepEqual(base, ['a', 'b']);
});

test('David 2026-12-08 · doctores en orden alfabético sin título, sin acentos ni mayúsculas, empate por cliente', () => {
  assert.equal(sinTituloProfesional('Dra. Adriana Zúñiga'), 'Adriana Zúñiga');
  assert.equal(sinTituloProfesional('Dr Carlos Mendoza'), 'Carlos Mendoza');
  assert.equal(sinTituloProfesional('C.D. Beatriz Ruiz'), 'Beatriz Ruiz');
  assert.equal(sinTituloProfesional('Lic. Dra. Ana Paz'), 'Ana Paz');
  assert.equal(sinTituloProfesional('Drake Soto'), 'Drake Soto', 'un nombre que empieza con «Dr…» pero no es título no se recorta');
  const nombres = ['Dra. Claudia Bernal', 'Dr. Álvaro Díaz', 'Dra. Adriana Zúñiga', 'Dr. Carlos Mendoza', 'lic. alicia Ruiz'].map((nombre) => ({nombre}));
  assert.deepEqual(nombres.sort(compararDentistas).map((x) => x.nombre), ['Dra. Adriana Zúñiga', 'lic. alicia Ruiz', 'Dr. Álvaro Díaz', 'Dr. Carlos Mendoza', 'Dra. Claudia Bernal']);
  const igual = [{nombre: 'Dr. Ana Paz', cliente: 'Clínica B'}, {nombre: 'Dra. Ana Paz', cliente: 'Clínica A'}];
  assert.deepEqual(igual.sort(compararDentistas).map((x) => x.cliente), ['Clínica A', 'Clínica B']);
});

test('orden con «ñ»: va después de «n» y antes de «o», con o sin mayúscula, y el servidor solo decide la primera página (la lista se reordena en el cliente)', () => {
  const nombres = ['Dr. Óscar Díaz', 'Dra. ÑANDÚ Soto', 'Dr. Nicolás Paz', 'Dr. zeta', 'Dra. ñoño Ruiz', 'Dra. Nora Vega'].map((nombre) => ({nombre}));
  assert.deepEqual(nombres.sort(compararDentistas).map((x) => x.nombre),
    ['Dr. Nicolás Paz', 'Dra. Nora Vega', 'Dra. ÑANDÚ Soto', 'Dra. ñoño Ruiz', 'Dr. Óscar Díaz', 'Dr. zeta']);
});
