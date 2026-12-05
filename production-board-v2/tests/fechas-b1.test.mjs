import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fecha, fechaHora, hora, hoyLaboratorio, fijarZonaLaboratorio, zonaLaboratorio } from '../apps/web/src/lib/fechas.js';

// B1 (auditoría de UX, David, 2026-12-05): un solo formato, 24 h, zona del laboratorio.
fijarZonaLaboratorio('America/Mexico_City');
const ahora = new Date('2026-12-05T18:00:00Z');

test('B1: fecha «12 nov 2026», fecha y hora «12 nov 2026, 18:33» en 24 h y en la zona del laboratorio', () => {
  // 00:33 UTC del 13 es 18:33 del 12 en México.
  assert.equal(fecha('2026-11-13T00:33:00Z'), '12 nov 2026');
  assert.equal(fechaHora('2026-11-13T00:33:00Z'), '12 nov 2026, 18:33');
  assert.equal(hora('2026-11-13T00:33:00Z'), '18:33');
  assert.equal(fechaHora('2026-03-01T06:05:00Z'), '1 mar 2026, 00:05');
  assert.equal(fecha(new Date('2026-09-15T17:00:00Z')), '15 sep 2026');
});

test('B1: en tablas se omite el año en curso', () => {
  assert.equal(fecha('2026-11-13T00:33:00Z', { tabla: true, ahora }), '12 nov');
  assert.equal(fechaHora('2026-11-13T00:33:00Z', { tabla: true, ahora }), '12 nov, 18:33');
  assert.equal(fecha('2025-11-13T00:33:00Z', { tabla: true, ahora }), '12 nov 2025');
});

test('B1: una fecha de calendario no se corre por la zona y un dato faltante es «—»', () => {
  assert.equal(fecha('2026-01-01'), '1 ene 2026');
  assert.equal(fechaHora('2026-01-01'), '1 ene 2026');
  assert.equal(hora('2026-01-01'), '—');
  for (const faltante of [null, undefined, '', 'no-es-fecha']) {
    assert.equal(fecha(faltante), '—');
    assert.equal(fechaHora(faltante), '—');
  }
});

test('B1: «hoy» es el día del laboratorio, no el UTC', () => {
  // 01:00 UTC del 6 de diciembre son las 19:00 del 5 en México.
  assert.equal(hoyLaboratorio(new Date('2026-12-06T01:00:00Z')), '2026-12-05');
  fijarZonaLaboratorio('Europe/Madrid');
  assert.equal(hoyLaboratorio(new Date('2026-12-05T23:30:00Z')), '2026-12-06');
  fijarZonaLaboratorio('Zona/Inexistente');
  assert.equal(zonaLaboratorio(), 'Europe/Madrid');
  fijarZonaLaboratorio('America/Mexico_City');
});
