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

// Estaciones dadas de alta sin capacidad (Configuración › Estaciones, capacidad 0): el motor elige igual la de menor capacidad,
// así que la pestaña muestra el pronóstico (con 0 por día) y no queda en blanco ni dice «sin estaciones» (revisor-spec ronda 3).
test('estaciones con capacidad 0: hay estación de menor capacidad y el aviso «sin estaciones» no sale', async () => {
  const { crearMotorFlujo } = await import('../shared/flujo/motor.js');
  const motor = crearMotorFlujo({ STATIONS: [{ id: 's', label: 'Estación · SINTÉTICO', kind: 'produccion' }], STATION_FLOW: { s: { capacityUnitsDay: 0 } },
    FLOW_NOW_ISO: '2026-10-11T09:00:00Z', PLAZOS: { jornadaH: 12, umbralRiesgoH: 4, diasHabiles: 5 }, FLOW_HISTORY: [], FLOW_EVENT_LABELS: {},
    FLOW_COSTS: { disponible: false }, RESTRICCIONES: {}, CAPACITY_FORECAST: [], FORECAST_ACCURACY: [], FORECAST_ESTADO: 'sin_permiso', CONSTRAINT_ACTIONS: {},
    timezone: 'UTC', finDeDia: (d) => Date.parse(d + 'T23:59:59Z') });
  const stations = motor.computeStationMetrics([]);
  assert.equal(stations.length, 1);
  const pronostico = motor.computeForecast([], stations, null, null);
  assert.equal(pronostico.limitante?.id, 's');
  assert.equal(pronostico.capacidadDiaria, 0);
  assert.equal(cap.sinEstacionesConCapacidad({ stations, pronostico }), false);
});
