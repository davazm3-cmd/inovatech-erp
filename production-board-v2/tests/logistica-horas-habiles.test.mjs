// LOG-07 / PEND-12-001 (DV-1201-07, DV-1201-09 y DV-1201-10): el aviso de resguardo cuenta solo las horas dentro del horario de trabajo del
// calendario del laboratorio (lunes a viernes, de 8:00 a 18:30), en días laborables y no feriados, en la zona del laboratorio. Prueba pura,
// sin base de datos: el umbral exacto y el umbral configurado.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {horasHabiles, resguardoVencido, avisoResguardoActivo, UMBRAL_RESGUARDO_HORAS} from '../apps/api/src/modulos/logistica/horas-habiles.js';
import {validarCalendarioCaptura, horarioDeCalendario} from '../shared/captura-fechas.mjs';

// El calendario vigente del laboratorio es el de Captura (1 = lunes … 7 = domingo) más su horario.
const cal = (extra = {}) => ({dias_laborables: [1, 2, 3, 4, 5], dias_no_laborables: [], dias_abiertos_extraordinarios: [], vigente_desde: '2026-01-01',
  horario_inicio: '08:00', horario_fin: '18:30', ...extra});
const CAL = cal();
const Z = 'America/Mexico_City'; // UTC-6 todo el año desde 2022
// Hora local de México expresada como instante (UTC-6).
const mx = (iso) => new Date(`${iso}-06:00`);

test('el umbral de fábrica es de 48 horas', () => assert.equal(UMBRAL_RESGUARDO_HORAS, 48));

test('dentro del horario cuenta las horas corridas; cada día hábil aporta 10,5 horas', () => {
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-23T08:30:00'), Z, CAL), 0.5);
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-23T18:30:00'), Z, CAL), 10.5);
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-24T08:00:00'), Z, CAL), 10.5); // lunes completo
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-27T08:00:00'), Z, CAL), 42); // lunes a jueves
});

test('fuera de horario no cuenta: la noche, antes de abrir y después de cerrar', () => {
  assert.equal(horasHabiles(mx('2026-11-23T19:00:00'), mx('2026-11-24T07:00:00'), Z, CAL), 0);
  assert.equal(horasHabiles(mx('2026-11-23T17:00:00'), mx('2026-11-24T09:00:00'), Z, CAL), 2.5); // 1,5 h del lunes + 1 h del martes
  assert.equal(horasHabiles(mx('2026-11-23T00:00:00'), mx('2026-11-23T08:00:00'), Z, CAL), 0);
  assert.equal(horasHabiles(mx('2026-11-23T18:30:00'), mx('2026-11-23T23:59:00'), Z, CAL), 0);
});

test('los sábados y domingos no cuentan', () => {
  // viernes 12:00 → lunes 12:00: 6,5 h del viernes y 4 h del lunes
  assert.equal(horasHabiles(mx('2026-11-27T12:00:00'), mx('2026-11-30T12:00:00'), Z, CAL), 10.5);
  assert.equal(horasHabiles(mx('2026-11-28T00:00:00'), mx('2026-11-30T00:00:00'), Z, CAL), 0); // todo un fin de semana
  assert.equal(horasHabiles(mx('2026-11-28T15:00:00'), mx('2026-11-30T09:00:00'), Z, CAL), 1); // solo la hora del lunes
});

test('un feriado (día no laborable del calendario) no cuenta, aunque sea entre semana', () => {
  const feriado = cal({dias_no_laborables: [{fecha: '2026-11-24', descripcion: 'Cierre (prueba)'}]}); // martes
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-25T08:00:00'), Z, CAL), 21);
  assert.equal(horasHabiles(mx('2026-11-23T08:00:00'), mx('2026-11-25T08:00:00'), Z, feriado), 10.5);
  // lunes 08:00 → viernes 14:00 son 48 h hábiles; con el martes feriado faltan 10,5 h, así que a esa hora todavía no vence
  assert.equal(resguardoVencido(mx('2026-11-23T08:00:00'), mx('2026-11-27T14:01:00'), Z, CAL), true);
  assert.equal(resguardoVencido(mx('2026-11-23T08:00:00'), mx('2026-11-27T14:01:00'), Z, feriado), false);
});

test('un sábado abierto de forma extraordinaria cuenta dentro de su horario; el domingo sigue sin contar', () => {
  const abierto = cal({dias_abiertos_extraordinarios: [{fecha: '2026-11-28', descripcion: 'Sábado abierto (prueba)'}]});
  assert.equal(horasHabiles(mx('2026-11-28T00:00:00'), mx('2026-11-30T00:00:00'), Z, CAL), 0);
  assert.equal(horasHabiles(mx('2026-11-28T00:00:00'), mx('2026-11-30T00:00:00'), Z, abierto), 10.5);
  assert.equal(horasHabiles(mx('2026-11-27T12:00:00'), mx('2026-11-30T12:00:00'), Z, abierto), 6.5 + 10.5 + 4);
});

test('exactamente el umbral no avisa; un minuto más sí', () => {
  const desde = mx('2026-11-23T08:00:00'); // lunes 08:00
  assert.equal(horasHabiles(desde, mx('2026-11-27T14:00:00'), Z, CAL), 48);
  assert.equal(resguardoVencido(desde, mx('2026-11-27T14:00:00'), Z, CAL), false);
  assert.equal(resguardoVencido(desde, mx('2026-11-27T14:01:00'), Z, CAL), true);
  assert.equal(resguardoVencido(desde, mx('2026-11-27T13:59:00'), Z, CAL), false);
});

test('el fin de semana alarga el plazo: lo que entra el viernes tarde vence hasta la semana siguiente', () => {
  const desde = mx('2026-11-27T10:00:00'); // viernes 10:00: 8,5 h ese día
  assert.equal(horasHabiles(desde, mx('2026-11-30T10:00:00'), Z, CAL), 8.5 + 2);
  assert.equal(resguardoVencido(desde, mx('2026-11-30T10:00:00'), Z, CAL), false);
  assert.equal(horasHabiles(desde, mx('2026-12-03T16:00:00'), Z, CAL), 48); // 8,5 + 3 × 10,5 + 8 h del jueves
  assert.equal(resguardoVencido(desde, mx('2026-12-03T16:00:00'), Z, CAL), false);
  assert.equal(resguardoVencido(desde, mx('2026-12-03T16:01:00'), Z, CAL), true);
});

test('el umbral configurado manda: con 24 horas vence antes y con 60 horas, después', () => {
  const desde = mx('2026-11-23T08:00:00');
  const hasta = mx('2026-11-25T18:30:00'); // 31,5 h hábiles
  assert.equal(horasHabiles(desde, hasta, Z, CAL), 31.5);
  assert.equal(resguardoVencido(desde, hasta, Z, CAL), false); // 48 de fábrica
  assert.equal(resguardoVencido(desde, hasta, Z, CAL, 24), true);
  assert.equal(resguardoVencido(desde, hasta, Z, CAL, 31.5), false);
  assert.equal(resguardoVencido(desde, hasta, Z, CAL, 60), false);
});

test('usa la zona del laboratorio: el sábado local no es el sábado UTC', () => {
  // viernes 23:00 en México = sábado 05:00 UTC: ya es fuera de horario en México y fin de semana en UTC; no cuenta de ninguna forma.
  assert.equal(horasHabiles(mx('2026-11-27T23:00:00'), mx('2026-11-28T03:00:00'), Z, CAL), 0);
  // viernes 17:00 en México = viernes 23:00 UTC; las 1,5 h hasta el cierre cuentan.
  assert.equal(horasHabiles(mx('2026-11-27T17:00:00'), mx('2026-11-27T20:00:00'), Z, CAL), 1.5);
  // lunes 09:00 en México = lunes 15:00 UTC; el domingo local no cuenta.
  assert.equal(horasHabiles(mx('2026-11-29T22:00:00'), mx('2026-11-30T09:00:00'), Z, CAL), 1);
});

test('desde posterior a hasta devuelve 0; acepta cadenas ISO', () => {
  assert.equal(horasHabiles(mx('2026-11-25T08:00:00'), mx('2026-11-24T08:00:00'), Z, CAL), 0);
  assert.equal(horasHabiles('2026-11-23T14:00:00Z', '2026-11-23T20:00:00Z', Z, CAL), 6); // 08:00 a 14:00 en México
});

test('otros días laborables del laboratorio: si trabaja de martes a sábado, el lunes no cuenta', () => {
  const martesASabado = cal({dias_laborables: [2, 3, 4, 5, 6]});
  assert.equal(horasHabiles(mx('2026-11-23T00:00:00'), mx('2026-11-24T00:00:00'), Z, martesASabado), 0); // lunes
  assert.equal(horasHabiles(mx('2026-11-28T00:00:00'), mx('2026-11-29T00:00:00'), Z, martesASabado), 10.5); // sábado
});

test('sin calendario vigente o sin su horario el aviso está apagado: no vence y la medida lo exige', () => {
  const sinHorario = cal({horario_inicio: undefined, horario_fin: undefined});
  const desde = mx('2026-01-05T08:00:00'), hasta = mx('2026-11-25T08:00:00');
  assert.equal(avisoResguardoActivo(CAL), true);
  for (const apagado of [null, undefined, sinHorario, cal({horario_inicio: null, horario_fin: null}), cal({horario_fin: undefined})]) {
    assert.equal(avisoResguardoActivo(apagado), false);
    assert.equal(resguardoVencido(desde, hasta, Z, apagado), false);
  }
  assert.throws(() => horasHabiles(desde, hasta, Z), RangeError);
  assert.throws(() => horasHabiles(desde, hasta, Z, sinHorario), RangeError);
});

test('Captura sigue aceptando un calendario sin horario; con horario lo valida completo y en orden', () => {
  assert.doesNotThrow(() => validarCalendarioCaptura(cal({horario_inicio: undefined, horario_fin: undefined})));
  assert.doesNotThrow(() => validarCalendarioCaptura(cal({horario_inicio: null, horario_fin: null})));
  assert.doesNotThrow(() => validarCalendarioCaptura(CAL));
  for (const malo of [{horario_fin: undefined}, {horario_inicio: undefined}, {horario_inicio: '18:30', horario_fin: '08:00'}, {horario_inicio: '08:00', horario_fin: '08:00'},
    {horario_inicio: '8:00'}, {horario_fin: '24:00'}, {horario_inicio: 800}]) {
    assert.throws(() => validarCalendarioCaptura(cal(malo)), e => e.code === 'DATOS_INVALIDOS', JSON.stringify(malo));
  }
  assert.deepEqual(horarioDeCalendario(CAL), {inicio: '08:00', fin: '18:30'});
  assert.equal(horarioDeCalendario(cal({horario_inicio: undefined, horario_fin: undefined})), null);
});
