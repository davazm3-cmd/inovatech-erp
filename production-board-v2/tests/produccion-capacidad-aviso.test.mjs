// Producción › Capacidad: aviso «Sin estaciones con capacidad configurada» (revisor-spec ronda 2, hallazgo B). Sale cuando no
// hay estaciones, falte o no otro ajuste; no sale cuando hay estaciones y lo que falta son los días hábiles.
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { createServer } from 'vite';

let vite, cap;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  cap = await vite.ssrLoadModule('/src/components/produccion/Capacidad.jsx');
});
after(async () => { await vite?.close(); });

const estacion = { id: 'pulido', label: 'Pulido', capacityTotal: 4 };
const pendiente = 'Configuración pendiente: días hábiles por semana (Configuración › Plazos de producción).';

test('sin estaciones: el aviso sale con o sin días hábiles', () => {
  assert.equal(cap.sinEstacionesConCapacidad({ stations: [], pronostico: { limitante: null } }), true);
  assert.equal(cap.sinEstacionesConCapacidad({ stations: [], pronostico: { limitante: null, pendiente } }), true);
});

test('con estaciones: el aviso no sale, ni con días hábiles pendientes', () => {
  assert.equal(cap.sinEstacionesConCapacidad({ stations: [estacion], pronostico: { limitante: null, pendiente } }), false);
  assert.equal(cap.sinEstacionesConCapacidad({ stations: [estacion], pronostico: { limitante: estacion } }), false);
});

test('sin pronóstico todavía: no hay aviso', () => {
  assert.equal(cap.sinEstacionesConCapacidad({ stations: [] }), false);
});
