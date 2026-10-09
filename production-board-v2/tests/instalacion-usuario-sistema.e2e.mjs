// AUD-121 (David, 2026-10-08; migración 078), sobre un laboratorio RECIÉN INSTALADO (npm run instalar, sin datos de ejemplo): la
// instalación crea la cuenta «Sistema (planificador)», a cuyo nombre corre el planificador; no inicia sesión (inactiva, sin identidad
// del proveedor OIDC), no tiene roles ni concesiones y no aparece en Usuarios. La bitácora de la instalación la nombra. En una
// instalación existente sin ella (anterior a la 078), el migrador real la crea, lo atribuye al primer administrador y es idempotente.
// La API corre en proceso (inject) con la configuración del entorno, como el servidor.
// Solo con el arnés en modo instalación:
//   node dev/erp/entorno-prueba.mjs --caso t15_inst --sin-servidores --instalar -- node --test tests/instalacion-usuario-sistema.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createApp} from '../apps/api/src/app.js';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';
import {digest, secret} from '../apps/api/src/security.js';
import {migrarConReintento} from '../apps/api/src/migrate.js';
import {USUARIO_SISTEMA} from '../apps/api/src/usuario-sistema.js';

const config = cargarConfig();
if (config.environment !== 'desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)) {
  throw new Error('Exige APP_ENV=desarrollo y ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
const owner = new pg.Pool(ownerDb(config));
const q = async (sql, params = []) => (await owner.query(sql, params)).rows;
let app, lab, admin, sesion;
const sistema = () => q(`SELECT u.id,u.display_name,u.active,u.system_kind,
    EXISTS(SELECT 1 FROM user_identities i WHERE (i.laboratory_id,i.user_id)=(u.laboratory_id,u.id)) AS identidad,
    EXISTS(SELECT 1 FROM user_roles r WHERE (r.laboratory_id,r.user_id)=(u.laboratory_id,u.id)) AS roles,
    EXISTS(SELECT 1 FROM user_grants g WHERE (g.laboratory_id,g.user_id)=(u.laboratory_id,u.id)) AS concesiones
  FROM users u WHERE u.system_kind IS NOT NULL`);

before(async () => {
  const [{personas, catalogo}] = await q('SELECT (SELECT count(*) FROM users WHERE system_kind IS NULL)::int AS personas,(SELECT count(*) FROM catalog_items)::int AS catalogo');
  if (personas !== 1 || catalogo !== 0) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  [{id: lab}] = await q('SELECT id FROM laboratory_context');
  [{id: admin}] = await q('SELECT id FROM users WHERE system_kind IS NULL');
  app = await createApp(config);
  const token = secret(), csrf = secret();
  await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')", [digest(token), lab, admin, csrf]);
  sesion = {token, csrf};
});
after(async () => {await app?.close(); await owner.end();});
const get = async url => {
  const r = await app.inject({url, headers: {cookie: `innovatech_session=${sesion.token}`, origin: config.origin, 'x-csrf-token': sesion.csrf}});
  return {status: r.statusCode, body: r.json()};
};

test('AUD-121: la instalación crea la cuenta «Sistema (planificador)» sin inicio de sesión ni roles, fuera de Usuarios, y la bitácora la nombra', async () => {
  const filas = await sistema();
  assert.equal(filas.length, 1);
  const [s] = filas;
  assert.deepEqual([s.display_name, s.active, s.system_kind, s.identidad, s.roles, s.concesiones], [USUARIO_SISTEMA.nombre, false, 'planificador', false, false, false]);
  const [inst] = await q("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='laboratorio_instalado'", [lab]);
  assert.equal(inst.data.usuario_sistema, s.id);
  const u = await get('/api/v1/configuracion/usuarios?estado=todos');
  assert.equal(u.status, 200, JSON.stringify(u.body));
  assert.deepEqual(u.body.items.map(x => x.id), [admin], 'Usuarios lista solo al administrador');
  assert.deepEqual([u.body.resumen.total, u.body.resumen.suspendidos], ['1', '0']);
  const p = await get('/api/v1/configuracion/planificador');
  assert.deepEqual([p.body.estado, p.body.corre_como, p.body.tareas.every(t => t.encendida === false)], ['apagado', USUARIO_SISTEMA.nombre, true],
    'el planificador sigue apagado de fábrica, con todas sus tareas apagadas');
});

test('AUD-121: en una instalación sin la cuenta (anterior a la 078), el migrador la crea, la atribuye al primer administrador y es idempotente', async () => {
  const [antes] = await sistema();
  await owner.query('DELETE FROM users WHERE id=$1', [antes.id]);
  const actualizar = async () => {
    const log = console.log; console.log = () => {};
    try {await migrarConReintento(config);} finally {console.log = log;}
  };
  await actualizar();
  const [s, ...otras] = await sistema();
  assert.deepEqual(otras, []);
  assert.deepEqual([s.display_name, s.active, s.identidad, s.roles], [USUARIO_SISTEMA.nombre, false, false, false]);
  const entradas = await q("SELECT actor_id,entity_id,data FROM audit_entries WHERE laboratory_id=$1 AND action='usuario_sistema_creado'", [lab]);
  assert.equal(entradas.length, 1);
  assert.deepEqual([entradas[0].actor_id, entradas[0].entity_id], [admin, s.id], 'atribuida al administrador de la instalación');
  assert.deepEqual(entradas[0].data, {herramienta: 'migrar', ejecutada_por: 'innovatech_owner (dueño de la base)', entorno: 'desarrollo', usuario: USUARIO_SISTEMA.nombre});
  await actualizar();
  assert.deepEqual((await sistema()).map(x => x.id), [s.id]);
  assert.equal((await q("SELECT count(*)::int AS n FROM audit_entries WHERE action='usuario_sistema_creado'"))[0].n, 1);
});
