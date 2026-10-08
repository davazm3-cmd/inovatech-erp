// AUD-47 (David, 2026-10-07), sobre un laboratorio RECIÉN INSTALADO (npm run instalar: sin catálogo, clientes, ajustes ni datos de
// ejemplo): la instalación crea una regla por cada tipo de aviso que emite el código (src/avisos-catalogo.js), con el comportamiento
// de hoy (panel encendido, correo apagado, audiencia de fábrica), y Configuración › Avisos las lista y deja ajustar como las de la
// base de desarrollo: canal, correo y audiencia, con su revisión y su entrada en la bitácora. No es un dato del laboratorio: solo
// hace visible y ajustable lo que ya pasa. La API corre en proceso (inject) con la configuración del entorno, como el servidor.
// AUD-61: «Compra por aprobar» y «OC aprobada» son dos tipos, cada uno con su regla y su audiencia de fábrica.
// Solo con el arnés en modo instalación:
//   node dev/erp/entorno-prueba.mjs --caso f46_inst --sin-servidores --instalar -- node --test tests/instalacion-avisos.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../apps/api/src/app.js';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';
import {digest, secret} from '../apps/api/src/security.js';
import {CATALOGO_AVISOS, reglasDeFabrica} from '../apps/api/src/avisos-catalogo.js';

const config = cargarConfig();
if (config.environment !== 'desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)) {
  throw new Error('Exige APP_ENV=desarrollo y ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
const owner = new pg.Pool(ownerDb(config));
const q = async (sql, params = []) => (await owner.query(sql, params)).rows;
let app, lab, admin, sesion;

before(async () => {
  const [{usuarios, catalogo, ajustes}] = await q(`SELECT (SELECT count(*) FROM users)::int AS usuarios,(SELECT count(*) FROM catalog_items)::int AS catalogo,
    (SELECT count(*) FROM settings_versions)::int AS ajustes`);
  if (usuarios !== 1 || catalogo !== 0 || ajustes !== 0) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  [{id: lab}] = await q('SELECT id FROM laboratory_context');
  [{id: admin}] = await q('SELECT id FROM users');
  app = await createApp(config);
  const token = secret(), csrf = secret();
  await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')", [digest(token), lab, admin, csrf]);
  sesion = {token, csrf};
});
after(async () => {await app?.close(); await owner.end();});

const headers = (extra = {}) => ({cookie: `innovatech_session=${sesion.token}`, origin: config.origin, 'x-csrf-token': sesion.csrf, ...extra});
const get = async url => {const r = await app.inject({url, headers: headers()}); return {status: r.statusCode, body: r.json()};};
const post = async (url, payload) => {
  const r = await app.inject({method: 'POST', url, payload, headers: headers({'idempotency-key': randomUUID()})});
  return {status: r.statusCode, body: r.json()};
};
const reglaBD = async kind => (await q('SELECT panel,email,audience_permission,revision::text AS revision FROM notification_rules WHERE laboratory_id=$1 AND kind=$2',
  [lab, kind]))[0];

test('instalación real: una regla por cada tipo de aviso del catálogo, con panel encendido, correo apagado y la audiencia de fábrica; sin datos del laboratorio', async () => {
  const reglas = await q('SELECT kind,panel,email,audience_permission,revision::text AS revision FROM notification_rules WHERE laboratory_id=$1 ORDER BY kind', [lab]);
  assert.deepEqual(reglas.map(({revision, ...r}) => r), reglasDeFabrica(), 'las reglas de fábrica del catálogo, ninguna más');
  assert.ok(reglas.every(r => r.revision === '1'), 'recién creadas');
  assert.equal(reglas.length, Object.keys(CATALOGO_AVISOS).length);
  // Lo que ya pasa: un tipo por permiso fija su audiencia; los dirigidos, ninguna (la regla los enciende o apaga). AUD-61: «Compra por
  // aprobar» fija la de quien aprueba compras y «OC aprobada», la de quien compra.
  const porTipo = Object.fromEntries(reglas.map(r => [r.kind, r.audience_permission]));
  assert.equal(porTipo['nomina.cancelacion_solicitada'], 'nomina.aprobar');
  assert.equal(porTipo['nomina.cancelacion_resuelta'], 'nomina.aprobar');
  assert.equal(porTipo['inventario.solicitud_por_cotizar'], 'inventario.costos');
  assert.equal(porTipo['destajo.cuarentena'], 'destajo.registrar');
  assert.deepEqual([porTipo['nomina.ajustes_descartados'], porTipo['nomina.cancelacion_rechazada']], [null, null]);
  assert.deepEqual([porTipo['inventario.compra'], porTipo['inventario.oc_aprobada']], ['inventario.aprobar_compras', 'inventario.comprar']);
  // Sin avisos emitidos ni configuración: solo las reglas, y la instalación las cuenta en su bitácora.
  assert.deepEqual(await q('SELECT count(*)::int AS n FROM notifications'), [{n: 0}]);
  const [bitacora] = await q("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='laboratorio_instalado'", [lab]);
  assert.equal(bitacora.data.reglas_aviso, String(reglas.length));
});

test('instalación real: Configuración › Avisos lista todas las reglas y deja ajustar canal, correo y audiencia (revisión y bitácora)', async () => {
  const lista = await get('/api/v1/configuracion/avisos/reglas');
  assert.equal(lista.status, 200, JSON.stringify(lista.body));
  assert.equal(lista.body.puede_gestionar, true, 'el primer administrador gestiona la configuración');
  assert.deepEqual(lista.body.items.map(x => x.kind), Object.keys(CATALOGO_AVISOS).sort());
  for (const t of Object.values(CATALOGO_AVISOS)) if (t.audiencia) assert.ok(lista.body.audiencias.includes(t.audiencia), t.audiencia);
  const guardar = async (kind, cambio) => {
    const cur = (await get('/api/v1/configuracion/avisos/reglas')).body.items.find(x => x.kind === kind);
    return post(`/api/v1/configuracion/avisos/reglas/${kind}`, {expected_revision: cur.revision, panel: cur.panel, email: cur.email,
      audience_permission: cur.audience_permission, ...cambio});
  };
  // Panel apagado y vuelto a encender; correo encendido; audiencia cambiada y regresada a la de fábrica.
  let r = await guardar('orden.aprobada', {panel: false});
  assert.deepEqual([r.status, r.body.revision], [200, '2'], JSON.stringify(r.body));
  assert.deepEqual(await reglaBD('orden.aprobada'), {panel: false, email: false, audience_permission: 'produccion.leer', revision: '2'});
  r = await guardar('orden.aprobada', {panel: true, email: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await reglaBD('orden.aprobada'), {panel: true, email: true, audience_permission: 'produccion.leer', revision: '3'});
  r = await guardar('nomina.cancelacion_resuelta', {audience_permission: 'finanzas.leer'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await reglaBD('nomina.cancelacion_resuelta')).audience_permission, 'finanzas.leer');
  r = await guardar('nomina.cancelacion_resuelta', {audience_permission: 'nomina.aprobar'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // «Compra por aprobar» (AUD-61) se ajusta como cualquiera: otro destinatario, o «Predeterminado del módulo» (sin audiencia: la del
  // código, que es la misma de fábrica).
  r = await guardar('inventario.compra', {audience_permission: 'inventario.leer'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await guardar('inventario.compra', {audience_permission: null});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await reglaBD('inventario.compra')).audience_permission, null);
  // Cada cambio queda en la bitácora del primer administrador.
  const cambios = await q("SELECT data->>'kind' AS kind FROM audit_entries WHERE laboratory_id=$1 AND action='regla_aviso_actualizada' AND actor_id=$2 ORDER BY occurred_at",
    [lab, admin]);
  assert.deepEqual(cambios.map(x => x.kind), ['orden.aprobada', 'orden.aprobada', 'nomina.cancelacion_resuelta', 'nomina.cancelacion_resuelta', 'inventario.compra',
    'inventario.compra']);
  // Una revisión vieja no pisa el cambio de otra persona.
  r = await post('/api/v1/configuracion/avisos/reglas/orden.aprobada', {expected_revision: '1', panel: true, email: false, audience_permission: 'produccion.leer'});
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
});
