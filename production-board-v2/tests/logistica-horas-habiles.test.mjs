// LOG-07 / PEND-12-001 (DV-1201-07): el aviso de resguardo mide horas sin sábados ni domingos, en la zona del laboratorio. Prueba pura,
// sin base de datos: el umbral exacto de 48 horas hábiles.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {horasHabiles, resguardoVencido, UMBRAL_RESGUARDO_HORAS} from '../apps/api/src/modulos/logistica/horas-habiles.js';

// El calendario vigente del laboratorio es el de Captura (1 = lunes … 7 = domingo).
const cal = (extra = {}) => ({dias_laborables: [1, 2, 3, 4, 5], dias_no_laborables: [], dias_abiertos_extraordinarios: [], vigente_desde: '2026-01-01', ...extra});
const CAL = cal();
const Z = 'America/Mexico_City'; // UTC-6 todo el año desde 2022
// Hora local de México expresada como instante (UTC-6).
const mx = (iso) => new Date(`${iso}-06:00`);

test('el umbral es de 48 horas', () => assert.equal(UMBRAL_RESGUARDO_HORAS, 48));

test('entre semana cuenta las horas corridas', () => {
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-25T08:00:00'), Z, CAL), 48); // lunes 08:00 → miércoles 08:00
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-23T08:30:00'), Z, CAL), 0.5);
});

test('los sábados y domingos no cuentan', () => {
  // viernes 12:00 → lunes 12:00: 12 h del viernes y 12 h del lunes
  assert.equal(horasHabiles(mx('2026-11-27T12:00:00'), mx('2026-11-30T12:00:00'), Z, CAL), 24);
  // todo un fin de semana
  assert.equal(horasHabiles(mx('2026-11-28T00:00:00'), mx('2026-11-30T00:00:00'), Z, CAL), 0);
  // desde el sábado en la tarde hasta el lunes en la mañana: solo las horas del lunes
  assert.equal(horasHabiles(mx('2026-11-28T15:00:00'), mx('2026-11-30T09:00:00'), Z, CAL), 9);
});

test('exactamente 48 horas hábiles no avisa; un minuto más sí', () => {
  const desde = mx('2026-11-23T08:00:00'); // lunes
  assert.equal(resguardoVencido(desde, mx('2026-11-25T08:00:00'), Z, CAL), false);
  assert.equal(resguardoVencido(desde, mx('2026-11-25T08:01:00'), Z, CAL), true);
  assert.equal(resguardoVencido(desde, mx('2026-11-25T07:59:00'), Z, CAL), false);
});

test('el fin de semana alarga el plazo: desde un viernes el límite llega hasta el martes', () => {
  const desde = mx('2026-11-27T10:00:00'); // viernes 10:00: 14 h ese día
  assert.equal(horasHabiles(desde, mx('2026-11-30T10:00:00'), Z, CAL), 24); // lunes 10:00: 14 + 10
  assert.equal(resguardoVencido(desde, mx('2026-11-30T10:00:00'), Z, CAL), false);
  assert.equal(horasHabiles(desde, mx('2026-12-01T10:00:00'), Z, CAL), 48); // martes 10:00: 14 + 24 + 10
  assert.equal(resguardoVencido(desde, mx('2026-12-01T10:00:00'), Z, CAL), false);
  assert.equal(resguardoVencido(desde, mx('2026-12-01T10:01:00'), Z, CAL), true);
});

test('usa la zona del laboratorio: el sábado local no es el sábado UTC', () => {
  // viernes 23:00 en México = sábado 05:00 UTC. En UTC ya sería fin de semana; en México faltan 1 h de viernes.
  assert.equal(horasHabiles(mx('2026-11-27T23:00:00'), mx('2026-11-28T03:00:00'), Z, CAL), 1);
  // lunes 00:30 en México = lunes 06:30 UTC; el domingo local no cuenta.
  assert.equal(horasHabiles(mx('2026-11-29T22:00:00'), mx('2026-11-30T01:00:00'), Z, CAL), 1);
});

test('desde posterior a hasta devuelve 0; acepta cadenas ISO', () => {
  assert.equal(horasHabiles(mx('2026-11-25T08:00:00'), mx('2026-11-24T08:00:00'), Z, CAL), 0);
  assert.equal(horasHabiles('2026-11-23T14:00:00Z', '2026-11-24T14:00:00Z', Z, CAL), 24);
});

test('un día no laborable del calendario no cuenta, aunque sea entre semana', () => {
  const feriado = cal({dias_no_laborables: [{fecha: '2026-11-24', descripcion: 'Cierre (prueba)'}]}); // martes
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-25T08:00:00'), Z, CAL), 48);
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-25T08:00:00'), Z, feriado), 24);
  assert.equal(resguardoVencido(mx('2026-11-23T08:00:00'), mx('2026-11-25T20:00:00'), Z, feriado), false); // 36 h hábiles con el cierre
  assert.equal(resguardoVencido(mx('2026-11-23T08:00:00'), mx('2026-11-25T20:00:00'), Z, CAL), true); // 60 h hábiles sin él
});

test('un sábado abierto de forma extraordinaria cuenta; el domingo sigue sin contar', () => {
  const abierto = cal({dias_abiertos_extraordinarios: [{fecha: '2026-11-28', descripcion: 'Sábado abierto (prueba)'}]});
  assert.equal(horasHabiles(mx('2026-11-28T00:00:00'), mx('2026-11-30T00:00:00'), Z, CAL), 0);
  assert.equal(horasHabiles(mx('2026-11-28T00:00:00'), mx('2026-11-30T00:00:00'), Z, abierto), 24);
  assert.equal(horasHabiles(mx('2026-11-27T12:00:00'), mx('2026-11-30T12:00:00'), Z, abierto), 12 + 24 + 12);
});

test('otros días laborables del laboratorio: si trabaja de martes a sábado, el lunes no cuenta', () => {
  const martesASabado = cal({dias_laborables: [2, 3, 4, 5, 6]});
  assert.equal(horasHabiles(mx('2026-11-23T00:00:00'), mx('2026-11-24T00:00:00'), Z, martesASabado), 0); // lunes
  assert.equal(horasHabiles(mx('2026-11-28T00:00:00'), mx('2026-11-29T00:00:00'), Z, martesASabado), 24); // sábado
});

test('sin calendario vigente el aviso queda en espera: no vence y la medida lo exige', () => {
  assert.equal(resguardoVencido(mx('2026-01-05T08:00:00'), mx('2026-11-25T08:00:00'), Z, null), false);
  assert.equal(resguardoVencido(mx('2026-01-05T08:00:00'), mx('2026-11-25T08:00:00'), Z, undefined), false);
  assert.throws(() => horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-25T08:00:00'), Z), RangeError);
});
