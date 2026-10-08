import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';
import {CATALOGO_AVISOS, reglasDeFabrica} from '../src/avisos-catalogo.js';

// AUD-47 (David, 2026-10-07) en la base de desarrollo, sobre PostgreSQL real: las semillas crean las reglas de aviso desde el mismo
// catálogo que usa npm run instalar (src/avisos-catalogo.js), una por cada tipo que emite el código, con el panel encendido y la
// audiencia de fábrica; de EJEMPLO, cinco con la preferencia de correo encendida. Configuración › Avisos las lista todas.
// La instalación real (sin datos de ejemplo) la prueba tests/instalacion-avisos.e2e.mjs con el arnés en modo --instalar.
let app, http;
const S = {};
const lab = config.labId;
const CORREO_DE_EJEMPLO = ['calidad.rechazo', 'equipos.falla', 'finanzas.vencido', 'orden.entregada', 'orden.requiere_correccion'];

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

test('AUD-47: la semilla crea una regla por cada tipo del catálogo de avisos, con el panel encendido y la audiencia de fábrica (correo de EJEMPLO en cinco)', async () => {
  const reglas = (await owner.query('SELECT kind,panel,email,audience_permission FROM notification_rules WHERE laboratory_id=$1 ORDER BY kind', [lab])).rows;
  assert.deepEqual(reglas, reglasDeFabrica().map(r => ({...r, email: CORREO_DE_EJEMPLO.includes(r.kind)})));
  // Ninguna regla de un tipo que el código no emite, y cada audiencia de fábrica es un permiso existente.
  const permisos = new Set((await owner.query('SELECT code FROM permissions')).rows.map(r => r.code));
  for (const [kind, t] of Object.entries(CATALOGO_AVISOS)) {
    for (const p of [t.audiencia, ...(t.audiencias ?? [])].filter(Boolean)) assert.ok(permisos.has(p), `${kind}: ${p} es un permiso`);
  }
});

test('AUD-47: Configuración › Avisos lista todas las reglas del catálogo; quien solo consulta las ve sin poder cambiarlas', async () => {
  const r = await http.get(S.admin, '/api/v1/configuracion/avisos/reglas');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.items.map(x => x.kind), Object.keys(CATALOGO_AVISOS).sort());
  assert.equal(r.body.puede_gestionar, true);
  // Las audiencias que ofrece el selector incluyen todas las de fábrica.
  for (const t of Object.values(CATALOGO_AVISOS)) {
    for (const p of [t.audiencia, ...(t.audiencias ?? [])].filter(Boolean)) assert.ok(r.body.audiencias.includes(p), p);
  }
  const lectura = await http.get(S.direccion, '/api/v1/configuracion/avisos/reglas');
  assert.deepEqual([lectura.status, lectura.body.items.length, lectura.body.puede_gestionar], [200, Object.keys(CATALOGO_AVISOS).length, false]);
});
