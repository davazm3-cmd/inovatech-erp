import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';
import {digest, secret} from '../src/security.js';
import {migrarConReintento} from '../src/migrate.js';
import {USUARIO_SISTEMA} from '../src/usuario-sistema.js';

// AUD-121 (decisión de David del 2026-10-08; migración 078), sobre PostgreSQL real con el runtime y los comandos reales: el
// planificador corre a nombre de la cuenta «Sistema (planificador)», creada al instalar (aquí, por la semilla) y, en una instalación
// existente, por el migrador. No inicia sesión, no tiene roles visibles y no aparece en Usuarios ni en los selectores de personas.
// La base lo repite. (Que el planificador corra a su nombre y la bitácora diga quién lo encendió: planificador.test.js.)
// Este archivo corre antes que planificador.test.js: la cuenta todavía no es actor de nada y la prueba del migrador puede quitarla y
// dejar que él la vuelva a crear.
let app, http;
const S = {};
const lab = config.labId;
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const sistema = async () => (await owner.query(`SELECT id,display_name,active,system_kind,
    EXISTS(SELECT 1 FROM user_identities i WHERE (i.laboratory_id,i.user_id)=(u.laboratory_id,u.id)) AS identidad,
    EXISTS(SELECT 1 FROM user_roles r WHERE (r.laboratory_id,r.user_id)=(u.laboratory_id,u.id)) AS roles,
    EXISTS(SELECT 1 FROM user_grants g WHERE (g.laboratory_id,g.user_id)=(u.laboratory_id,u.id)) AS concesiones
  FROM users u WHERE u.laboratory_id=$1 AND u.system_kind IS NOT NULL`, [lab])).rows;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

test('AUD-121: hay una sola cuenta «Sistema (planificador)», inactiva, sin identidad, roles ni concesiones', async () => {
  const filas = await sistema();
  assert.equal(filas.length, 1);
  const [s] = filas;
  assert.deepEqual([s.display_name, s.active, s.system_kind, s.identidad, s.roles, s.concesiones], [USUARIO_SISTEMA.nombre, false, 'planificador', false, false, false]);
  // Una segunda cuenta del sistema no cabe (índice único por laboratorio).
  await assert.rejects(owner.query("INSERT INTO users(laboratory_id,id,display_name,active,system_kind) VALUES($1,$2,'Otra · SINTÉTICA',false,'planificador')", [lab, randomUUID()]),
    /users_system_kind/);
  // Nace inactiva: activa no se admite.
  await assert.rejects(owner.query("INSERT INTO users(laboratory_id,id,display_name,active,system_kind) VALUES($1,$2,'Activa · SINTÉTICA',true,'planificador')", [lab, randomUUID()]),
    /users_sistema_no_inicia_sesion|users_system_kind/);
});

test('AUD-121: no aparece en Usuarios (ni en su resumen), ni en las cuentas que se vinculan al Personal, ni en el selector de personas', async () => {
  const [s] = await sistema();
  for (const estado of ['todos', 'activos', 'suspendidos']) {
    const r = ok(await http.get(S.admin, `/api/v1/configuracion/usuarios?estado=${estado}&limit=200`));
    assert.ok(!r.items.some(u => u.id === s.id), `Usuarios (${estado}) no la lista`);
    assert.ok(r.items.length > 0 || estado === 'suspendidos');
  }
  const r = ok(await http.get(S.admin, '/api/v1/configuracion/usuarios?estado=todos&limit=200'));
  const personas = (await owner.query('SELECT count(*)::int AS n,count(*) FILTER (WHERE NOT active)::int AS s FROM users WHERE laboratory_id=$1 AND system_kind IS NULL', [lab])).rows[0];
  assert.deepEqual([r.resumen.total, r.resumen.suspendidos], [String(personas.n), String(personas.s)], 'el resumen cuenta solo personas');
  const personal = ok(await http.get(S.admin, '/api/v1/configuracion/personal'));
  assert.ok(!personal.opciones.usuarios.some(u => u.id === s.id), 'no se vincula a una ficha de Personal');
  assert.ok(personal.opciones.usuarios.some(u => u.id === USERS.admin), 'las personas sí');
  const activos = ok(await http.get(S.coordinador, '/api/v1/usuarios-activos'));
  assert.ok(!activos.items.some(u => u.id === s.id), 'el selector de responsables y menciones no la ofrece');
  assert.ok(activos.items.some(u => u.id === USERS.admin));
  // Con permisos: los selectores por permiso (p. ej., responsables de cobranza) tampoco, porque no tiene ninguno.
  const resp = ok(await http.get(S.admin, '/api/v1/finanzas/cobranza/responsables'));
  assert.ok(!resp.items.some(u => u.id === s.id));
});

test('AUD-121: no inicia sesión ni recibe roles; Administración no la reactiva; su nombre no cambia y una persona no se vuelve cuenta del sistema (la base lo repite)', async () => {
  const [s] = await sistema();
  // Sin sesión ni identidad del proveedor OIDC.
  await assert.rejects(owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",
    [digest(secret()), lab, s.id, secret()]), /USUARIO_SISTEMA/);
  await assert.rejects(owner.query('INSERT INTO user_identities(laboratory_id,user_id,issuer,subject) VALUES($1,$2,$3,$4)', [lab, s.id, config.issuer, randomUUID()]),
    /USUARIO_SISTEMA/);
  // Sin roles ni concesiones, tampoco por los comandos de Administración.
  const rol = (await owner.query('SELECT id FROM roles WHERE laboratory_id=$1 ORDER BY label LIMIT 1', [lab])).rows[0].id;
  let r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${s.id}/roles`, {role_id: rol, miembro: true});
  assert.deepEqual([r.status, r.body.code], [409, 'USUARIO_SISTEMA'], JSON.stringify(r.body));
  await assert.rejects(owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,'ordenes.leer','laboratorio',NULL)",
    [randomUUID(), lab, s.id]), /USUARIO_SISTEMA/);
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${s.id}/estado`, {activo: true});
  assert.deepEqual([r.status, r.body.code], [409, 'USUARIO_SISTEMA'], JSON.stringify(r.body));
  await assert.rejects(owner.query("UPDATE users SET display_name='Otro nombre' WHERE laboratory_id=$1 AND id=$2", [lab, s.id]), /USUARIO_SISTEMA/);
  await assert.rejects(owner.query("UPDATE users SET system_kind='planificador' WHERE laboratory_id=$1 AND id=$2", [lab, USERS.coordinador]), /USUARIO_SISTEMA/);
  assert.deepEqual(await sistema(), [s], 'nada cambió');
  // Una persona sigue recibiendo roles y suspendiéndose como siempre (el disparador solo mira la cuenta del sistema).
  const u = randomUUID();
  await owner.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'Persona AUD-121 · SINTÉTICA')", [lab, u]);
  ok(await http.post(S.admin, `/api/v1/configuracion/usuarios/${u}/roles`, {role_id: rol, miembro: true}));
  ok(await http.post(S.admin, `/api/v1/configuracion/usuarios/${u}/roles`, {role_id: rol, miembro: false}));
  ok(await http.post(S.admin, `/api/v1/configuracion/usuarios/${u}/estado`, {activo: false}));
});

test('AUD-121: en una instalación existente, el migrador crea la cuenta que falte, lo anota en la bitácora y es idempotente', async () => {
  const [antes] = await sistema();
  // Simula una base anterior a la 078: sin cuenta del sistema. En esta suite solo es actor de los conteos de la semilla que
  // concilió sin diferencias (David, 2026-12-18); se apartan sin guardas ni llaves y al final pasan a la cuenta nueva.
  const conciliados = (await owner.query('SELECT id FROM inventory_counts WHERE laboratory_id=$1 AND decided_by=$2', [lab, antes.id])).rows.map(r => r.id);
  const sinGuardas = async (sql, args) => {
    const c = await owner.connect();
    try {
      await c.query('BEGIN'); await c.query("SET LOCAL session_replication_role='replica'");
      await c.query(sql, args); await c.query('COMMIT');
    } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  };
  await sinGuardas('DELETE FROM users WHERE laboratory_id=$1 AND id=$2', [lab, antes.id]);
  // Sin la cuenta, un conteo sin diferencias no se concilia: 409 controlado (no 503) y el conteo sigue abierto (David, 2026-12-18).
  const [p] = (await owner.query(`SELECT b.lot_id,b.warehouse_id,b.on_hand::text AS q FROM stock_balances b JOIN warehouses w ON (w.laboratory_id,w.id)=(b.laboratory_id,b.warehouse_id)
    WHERE b.laboratory_id=$1 AND b.on_hand>0 AND w.active AND NOT EXISTS(SELECT 1 FROM inventory_count_lines x JOIN inventory_counts k ON (k.laboratory_id,k.id)=(x.laboratory_id,x.count_id)
      WHERE x.laboratory_id=b.laboratory_id AND x.lot_id=b.lot_id AND k.status IN ('abierto','en_revision')) ORDER BY b.lot_id LIMIT 1`, [lab])).rows;
  const conteo = await http.post(S.admin, '/api/v1/inventario/conteos', {warehouse_id: p.warehouse_id, scope: 'lote', lot_id: p.lot_id, notes: 'Prueba AUD-121 (sintético)'});
  assert.equal(conteo.status, 201, JSON.stringify(conteo.body));
  let det = (await http.get(S.admin, `/api/v1/inventario/conteos/${conteo.body.count_id}`)).body;
  assert.equal((await http.post(S.admin, `/api/v1/inventario/conteos/${conteo.body.count_id}/lineas`, {expected_revision: det.revision, lines: [{line: 1, counted_qty: p.q}]})).status, 200);
  det = (await http.get(S.admin, `/api/v1/inventario/conteos/${conteo.body.count_id}`)).body;
  const envio = await http.post(S.admin, `/api/v1/inventario/conteos/${conteo.body.count_id}/envio`, {expected_revision: det.revision});
  assert.deepEqual([envio.status, envio.body.code], [409, 'CUENTA_SISTEMA_FALTANTE'], JSON.stringify(envio.body));
  assert.equal((await owner.query('SELECT status FROM inventory_counts WHERE laboratory_id=$1 AND id=$2', [lab, conteo.body.count_id])).rows[0].status, 'abierto');
  det = (await http.get(S.admin, `/api/v1/inventario/conteos/${conteo.body.count_id}`)).body;
  assert.equal((await http.post(S.admin, `/api/v1/inventario/conteos/${conteo.body.count_id}/cancelacion`, {expected_revision: det.revision, reason: 'Fin de la prueba AUD-121'})).status, 200);
  assert.deepEqual(await sistema(), []);
  const bitacora = async () => (await owner.query(`SELECT actor_id,module,entity,entity_id,operation_id,data FROM audit_entries
    WHERE laboratory_id=$1 AND action='usuario_sistema_creado' ORDER BY occurred_at,id`, [lab])).rows;
  const previas = (await bitacora()).length;
  const actualizar = async () => {
    const log = console.log; console.log = () => {};
    try {await migrarConReintento(config);} finally {console.log = log;}
  };
  await actualizar();
  const [s] = await sistema();
  assert.ok(s && s.id !== antes.id, 'el migrador la creó');
  if (conciliados.length) await sinGuardas('UPDATE inventory_counts SET decided_by=$3 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab, conciliados, s.id]);
  assert.deepEqual([s.display_name, s.active, s.identidad, s.roles, s.concesiones], [USUARIO_SISTEMA.nombre, false, false, false, false]);
  const nuevas = (await bitacora()).slice(previas);
  assert.equal(nuevas.length, 1);
  // En una base sembrada no hay «laboratorio_instalado»: se atribuye a quien administra accesos (concesión directa; en la suite
  // completa otras pruebas crean más personas con ella, así que no se fija cuál), ejecutada por el dueño de la base.
  assert.equal((await owner.query("SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND action='laboratorio_instalado'", [lab])).rowCount, 0);
  assert.deepEqual([nuevas[0].module, nuevas[0].entity, nuevas[0].entity_id, nuevas[0].operation_id], ['configuracion', 'usuario', s.id, null]);
  const atribuida = (await owner.query(`SELECT u.active FROM user_grants g JOIN users u ON (u.laboratory_id,u.id)=(g.laboratory_id,g.user_id)
    WHERE g.laboratory_id=$1 AND g.user_id=$2 AND g.permission='configuracion.usuarios' AND g.scope='laboratorio'`, [lab, nuevas[0].actor_id])).rows;
  assert.deepEqual(atribuida, [{active: true}], 'atribuida a una persona activa que administra accesos');
  assert.deepEqual(nuevas[0].data, {herramienta: 'migrar', ejecutada_por: 'innovatech_owner (dueño de la base)', entorno: 'desarrollo', usuario: USUARIO_SISTEMA.nombre});
  // Idempotente: otra actualización no crea otra ni escribe en la bitácora.
  await actualizar();
  assert.deepEqual(await sistema(), [s]);
  assert.equal((await bitacora()).length, previas + 1);
});
