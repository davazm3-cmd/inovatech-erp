import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente} from './helpers.js';

// Bloque G (docs/ERP-PENDIENTES.md): efectos de configuración que entrega la API.
// - Nombre e identidad visual en la sesión: los aplica toda la interfaz.
// - Inicio de semana en la estructura de Producción (DEF-04): agrupa su mapa de calor semanal.
let app, http;
const S = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'tecnico']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

async function ajustar(scope, cambios, motivo) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios}, reason: motivo});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur.payload;
}

test('sesión: nombre del laboratorio e identidad visual configurados (cualquier usuario, sin importes); un cambio se refleja en la siguiente lectura', async () => {
  let s = (await http.get(S.tecnico, '/api/v1/session')).body;
  assert.equal(s.laboratory_name, 'Mancilla InovvaTech · ensayo sintético');
  assert.deepEqual(s.branding, {color_primario: '#1a73e8', color_secundario: '#0f4c81', fuente: 'inter'});
  const antesGeneral = await ajustar('laboratorio.general', {nombre: 'Laboratorio de prueba · SINTÉTICO'}, 'Prueba: nombre en la cabecera');
  const antesMarca = await ajustar('identidad.marca', {color_primario: '#aa3300', fuente: 'system'}, 'Prueba: identidad visual');
  try {
    s = (await http.get(S.tecnico, '/api/v1/session')).body;
    assert.equal(s.laboratory_name, 'Laboratorio de prueba · SINTÉTICO');
    assert.deepEqual(s.branding, {color_primario: '#aa3300', color_secundario: '#0f4c81', fuente: 'system'});
  } finally {
    await ajustar('laboratorio.general', antesGeneral, 'Prueba: restaurar nombre');
    await ajustar('identidad.marca', antesMarca, 'Prueba: restaurar identidad');
  }
});

test('Producción recibe el inicio de semana del laboratorio (el mismo de Inteligencia) para su mapa de calor semanal', async () => {
  let e = (await http.get(S.tecnico, '/api/v1/produccion/estructura')).body;
  assert.equal(e.settings['laboratorio.operacion'].dia_inicio_semana, 'lunes');
  const antes = await ajustar('laboratorio.operacion', {dia_inicio_semana: 'domingo'}, 'Prueba: semana desde el domingo');
  try {
    e = (await http.get(S.tecnico, '/api/v1/produccion/estructura')).body;
    assert.equal(e.settings['laboratorio.operacion'].dia_inicio_semana, 'domingo');
  } finally {
    await ajustar('laboratorio.operacion', antes, 'Prueba: restaurar inicio de semana');
  }
});
