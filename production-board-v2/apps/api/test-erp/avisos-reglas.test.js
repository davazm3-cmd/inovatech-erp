import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';
import {CATALOGO_AVISOS, reglasDeFabrica, crearReglasDeFabrica} from '../src/avisos-catalogo.js';
import {migrarConReintento} from '../src/migrate.js';

// AUD-47 (David, 2026-10-07) en la base de desarrollo, sobre PostgreSQL real: las semillas crean las reglas de aviso desde el mismo
// catálogo que usa npm run instalar (src/avisos-catalogo.js), una por cada tipo que emite el código, con el panel encendido y la
// audiencia de fábrica; de EJEMPLO, cinco con la preferencia de correo encendida. Configuración › Avisos las lista todas.
// AUD-64 (David, 2026-10-07): cada actualización (el migrador) crea las que falten, con el comportamiento de fábrica, sin tocar las
// existentes, y lo anota en la bitácora.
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

// AUD-64 con el migrador real (npm run erp:migrate; sin migraciones pendientes, solo completa las reglas). En una base de desarrollo
// sembrada no hay entrada «laboratorio_instalado»: la bitácora atribuye la actualización a quien administra accesos (Administración).
test('AUD-64: actualizar crea las reglas que faltan con el comportamiento de fábrica (también la de «OC aprobada», AUD-61), no toca las ajustadas, lo anota en la bitácora y es idempotente', async () => {
  const BORRADA = 'equipos.uso_umbral', NUEVA = 'inventario.oc_aprobada', AJUSTADA = 'equipos.mantenimiento_proximo';
  const fila = async kind => (await owner.query(`SELECT kind,panel,email,audience_permission,revision::text AS revision FROM notification_rules
    WHERE laboratory_id=$1 AND kind=$2`, [lab, kind])).rows[0] ?? null;
  const fabrica = kind => ({...reglasDeFabrica().find(r => r.kind === kind), revision: '1'});
  const bitacora = async () => (await owner.query(`SELECT actor_id,module,entity,entity_id,operation_id,data FROM audit_entries
    WHERE laboratory_id=$1 AND action='reglas_aviso_creadas' ORDER BY occurred_at,id`, [lab])).rows;
  const listadas = async () => (await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).body.items.map(x => x.kind);
  const actualizar = async () => {
    const log = console.log; console.log = () => {};
    try {await migrarConReintento(config);} finally {console.log = log;}
  };
  const inicial = await fila(AJUSTADA);
  const previas = (await bitacora()).length;
  try {
    // Una base sin dos reglas (una borrada y la de un tipo que el código agregó después, como «OC aprobada» de AUD-61) y con otra que
    // el laboratorio ajustó en Configuración › Avisos (panel, correo y destinatario).
    await owner.query('DELETE FROM notification_rules WHERE laboratory_id=$1 AND kind=ANY($2::text[])', [lab, [BORRADA, NUEVA]]);
    const r = await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${AJUSTADA}`, {expected_revision: inicial.revision, panel: false, email: true,
      audience_permission: 'finanzas.leer'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const ajustada = await fila(AJUSTADA);
    assert.deepEqual([ajustada.panel, ajustada.email, ajustada.audience_permission], [false, true, 'finanzas.leer']);
    assert.ok(!(await listadas()).some(k => [BORRADA, NUEVA].includes(k)), 'sin regla, Configuración no las lista');

    await actualizar();
    // La borrada y la del tipo nuevo vuelven con el comportamiento de fábrica; la ajustada queda igual (ni su revisión cambia).
    assert.deepEqual(await fila(BORRADA), fabrica(BORRADA));
    assert.deepEqual(await fila(NUEVA), {kind: NUEVA, panel: true, email: false, audience_permission: 'inventario.comprar', revision: '1'});
    assert.deepEqual(await fila(AJUSTADA), ajustada);
    assert.deepEqual(await listadas(), Object.keys(CATALOGO_AVISOS).sort(), 'Configuración › Avisos lista otra vez todos los tipos');
    // Una entrada en la bitácora con los tipos creados, atribuida a quien administra accesos y ejecutada por el dueño de la base.
    const nuevas = (await bitacora()).slice(previas);
    assert.equal(nuevas.length, 1, JSON.stringify(nuevas));
    assert.deepEqual([nuevas[0].actor_id, nuevas[0].module, nuevas[0].entity, nuevas[0].entity_id, nuevas[0].operation_id], [USERS.admin, 'configuracion', 'regla_aviso', null, null]);
    assert.deepEqual(nuevas[0].data, {herramienta: 'migrar', ejecutada_por: 'innovatech_owner (dueño de la base)', entorno: 'desarrollo', reglas_aviso: '2',
      tipos: [BORRADA, NUEVA]});
    // La API la muestra en Configuración › Auditoría.
    const aud = await http.get(S.admin, '/api/v1/configuracion/auditoria?accion=reglas_aviso_creadas&limit=5');
    assert.equal(aud.status, 200, JSON.stringify(aud.body));
    assert.deepEqual(aud.body.items[0].data.tipos, [BORRADA, NUEVA]);

    // Idempotente: otra actualización no crea nada, no escribe en la bitácora y no toca ninguna regla.
    const todas = async () => (await owner.query('SELECT kind,panel,email,audience_permission,revision::text AS revision FROM notification_rules WHERE laboratory_id=$1 ORDER BY kind',
      [lab])).rows;
    const antes = await todas();
    await actualizar();
    assert.deepEqual(await todas(), antes);
    assert.equal((await bitacora()).length, previas + 1);
  } finally {
    // Pase lo que pase, la base queda como estaba para las demás suites: las reglas que falten, de fábrica, y la ajustada, restaurada.
    await crearReglasDeFabrica(owner, lab);
    const cur = await fila(AJUSTADA);
    const r = await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${AJUSTADA}`, {expected_revision: cur.revision, panel: inicial.panel, email: inicial.email,
      audience_permission: inicial.audience_permission});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
