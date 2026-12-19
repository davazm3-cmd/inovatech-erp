import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, config, USERS} from './helpers.js';
import {poolRuntime, dbConLaboratorio} from '../src/conexiones.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

// RLS etapa 2, tanda 6 (DV-1130-04 y DV-1201-05, migración 249): Plataforma y Salud, la última. El rol runtime solo ve y escribe las
// filas de `innovatech.laboratory_id`; sin la variable o con otro laboratorio ve cero filas. El propietario (superusuario) se salta RLS.
// Ninguna tabla con `laboratory_id` queda sin RLS: la lista de excepciones justificadas está vacía y la última prueba la exige.
const TABLAS_TANDA = `attachment_contents attachment_objects attachment_visibility_changes attachment_withdrawals
  attachments audit_entries bi_forecast_snapshots bi_strategies
  bi_strategy_events health_changes health_custody_consumption health_custody_delivery
  health_custody_state health_material_facts health_material_keys health_material_state
  health_production_facts health_production_state history_changes history_new_orders
  notification_reads notification_resolutions notification_rules notification_unread_marks
  notifications read_queries read_query_items read_version_items
  read_versions role_permissions roles scheduler_runs
  scheduler_settings_versions sessions settings_current settings_versions
  sites staff_badge_pins staff_members unit_changes
  user_dentist_links user_grants user_identities user_invitations
  user_preferences user_profiles user_roles users`.split(/\s+/);
const TABLAS = `c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname = ANY('{${TABLAS_TANDA.join(',')}}')`;
// Excepciones justificadas: tablas con `laboratory_id` sin RLS. Ninguna (la autenticación entra: el pool de la API lleva la variable desde el arranque).
const EXCEPCIONES = [];
const TABLAS_AUTENTICACION = ['users', 'user_identities', 'user_invitations', 'sessions', 'roles', 'role_permissions', 'user_roles', 'user_grants', 'user_profiles'];
let sin, otro, propio;

before(async () => {
  await exigirBaseDePrueba(owner, config.db.database);
  sin = new pg.Pool({...config.db, max: 1});                                      // rol runtime sin variable de sesión
  otro = new pg.Pool({...dbConLaboratorio(config.db, randomUUID()), max: 1});   // otro laboratorio
  propio = poolRuntime(config, {max: 1});                                         // el de esta instalación
});
after(async () => {
  await Promise.all([sin?.end(), otro?.end(), propio?.end()]);
  await owner.end();
});

// Transacción del propietario que se deshace: concede escritura al rol runtime en las tablas de prueba, inserta la fila sin
// disparadores ni claves foráneas y ejecuta `fn` como `innovatech_api`.
async function comoRuntime(fixture, fn) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('GRANT INSERT, UPDATE, DELETE ON public.sites, public.sessions, public.notifications, public.audit_entries, public.user_preferences TO innovatech_api');
    await c.query("SET LOCAL session_replication_role='replica'");
    await fixture(c);
    await c.query("SET LOCAL session_replication_role='origin'");
    await c.query('SET LOCAL ROLE innovatech_api');
    return await fn(c, lab => c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]));
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
}

// Ciclo común: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra; con la propia sí se ve.
// `col` es la clave de la fila (`id`, salvo `sessions`, que se identifica por `token_hash`).
async function cicloTabla({tabla, insertar, valores, consulta, ids, actualizar, soloAjeno = false, col = 'id'}) {
  await comoRuntime(c => c.query(insertar, valores), async (c, variable) => {
    // Sin variable o con otro laboratorio RLS rechaza la inserción (con INSERT concedido: varias tablas solo se escriben por funciones DEFINER).
    for (const lab of ['', randomUUID()]) {
      await c.query('SAVEPOINT sin');
      await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]);
      await assert.rejects(c.query(insertar, [randomUUID(), ...valores.slice(1)]), {code: '42501', message: /row-level security/}, `${tabla}: INSERT con variable «${lab}»`);
      await c.query('ROLLBACK TO SAVEPOINT sin');
    }
    await c.query("SELECT set_config('innovatech.laboratory_id','',true)");
    assert.equal((await c.query(consulta, ids)).rows[0].n, 0, `${tabla}: sin variable`);
    await variable(randomUUID());
    assert.equal((await c.query(consulta, ids)).rows[0].n, 0, `${tabla}: otro laboratorio`);
    assert.equal((await c.query(actualizar, ids)).rowCount, 0, `${tabla}: UPDATE ajeno`);
    assert.equal((await c.query(`DELETE FROM ${tabla} WHERE ${col}=$1`, [ids[0]])).rowCount, 0, `${tabla}: DELETE ajeno`);
    await variable(config.labId);
    assert.equal((await c.query(consulta, ids)).rows[0].n, 1, `${tabla}: con la variable propia`);
    // WITH CHECK: con la variable propia no se escribe una fila de otro laboratorio.
    await c.query('SAVEPOINT ajeno');
    await assert.rejects(c.query(insertar, [randomUUID(), ...valores.slice(1)]), {code: '42501', message: /row-level security/});
    await c.query('ROLLBACK TO SAVEPOINT ajeno');
    // Los disparadores de la tabla pueden vetar la edición propia del runtime (no es lo que se prueba aquí): se omite si `soloAjeno`.
    if (!soloAjeno) {
      assert.equal((await c.query(actualizar, ids)).rowCount, 1, `${tabla}: UPDATE propio`);
      assert.equal((await c.query(`DELETE FROM ${tabla} WHERE ${col}=$1`, [ids[0]])).rowCount, 1, `${tabla}: DELETE propio`);
    }
  });
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM ${tabla} WHERE ${col}=$1`, [ids[0]])).rows[0].n, 0);
}

test('sites: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const id = randomUUID();
  assert.ok((await owner.query('SELECT count(*)::int AS n FROM sites')).rows[0].n >= 1, 'el propietario ve las sedes sembradas (se salta RLS)');
  await cicloTabla({tabla: 'sites', insertar: 'INSERT INTO sites(laboratory_id,id,code,display_name) VALUES($1,$2,$3,$4)',
    valores: [config.labId, id, 'rls' + id.slice(0, 8), 'Sede RLS'], consulta: 'SELECT count(*)::int AS n FROM sites WHERE id=$1', ids: [id],
    actualizar: "UPDATE sites SET display_name=display_name||'x',revision=revision+1 WHERE id=$1"});
});

test('sessions (autenticación): el runtime solo ve, renueva y revoca las sesiones de su laboratorio', async () => {
  const token = 'rls' + randomUUID().replaceAll('-', '');
  await cicloTabla({tabla: 'sessions', col: 'token_hash', insertar: "INSERT INTO sessions(laboratory_id,token_hash,user_id,csrf_token,expires_at) VALUES($1,$2,$3,'csrf',now()+interval '1 hour')",
    valores: [config.labId, token, USERS.admin], consulta: 'SELECT count(*)::int AS n FROM sessions WHERE token_hash=$1', ids: [token],
    actualizar: 'UPDATE sessions SET revoked=true WHERE token_hash=$1'});
});

test('notifications: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const id = randomUUID();
  await cicloTabla({tabla: 'notifications', insertar: 'INSERT INTO notifications(laboratory_id,id,kind,severity,module,title,audience_user_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
    valores: [config.labId, id, 'aviso', 'info', 'configuracion', 'Aviso RLS', USERS.admin], consulta: 'SELECT count(*)::int AS n FROM notifications WHERE id=$1', ids: [id],
    actualizar: "UPDATE notifications SET title=title||'x' WHERE id=$1", soloAjeno: true});
});

test('audit_entries: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const id = randomUUID();
  await cicloTabla({tabla: 'audit_entries', insertar: 'INSERT INTO audit_entries(laboratory_id,id,actor_id,module,entity,action) VALUES($1,$2,$3,$4,$5,$6)',
    valores: [config.labId, id, USERS.admin, 'configuracion', 'prueba', 'rls'], consulta: 'SELECT count(*)::int AS n FROM audit_entries WHERE id=$1', ids: [id],
    actualizar: "UPDATE audit_entries SET action=action||'x' WHERE id=$1", soloAjeno: true});
});

test('autenticación: la API resuelve usuario, identidad, roles y permisos con la variable de su pool; sin ella o con otro laboratorio no ve nada', async () => {
  // El único pool de la aplicación (`createApp`) y los refrescadores nacen con `dbConLaboratorio`: login, OIDC, sesiones e invitaciones
  // corren con la variable. Sin ella (la conexión de arranque solo lee `laboratory_context`) ninguna tabla de autenticación se ve.
  for (const t of TABLAS_AUTENTICACION) {
    const propias = (await owner.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
    if (t !== 'user_invitations' && t !== 'sessions') assert.ok(propias >= 1, `la semilla tiene filas en ${t}`);
    assert.equal((await sin.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} sin variable`);
    assert.equal((await otro.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} otro laboratorio`);
    assert.equal((await propio.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, propias, `${t} laboratorio propio`);
  }
  // La resolución del usuario por identidad, como la hace la autenticación, con la variable propia.
  const id = (await owner.query('SELECT issuer,subject,user_id FROM user_identities WHERE laboratory_id=$1 ORDER BY user_id LIMIT 1', [config.labId])).rows[0];
  const buscar = (pool) => pool.query('SELECT u.id FROM user_identities i JOIN users u ON (u.laboratory_id,u.id)=(i.laboratory_id,i.user_id) WHERE i.issuer=$1 AND i.subject=$2', [id.issuer, id.subject]);
  assert.deepEqual((await buscar(propio)).rows, [{id: id.user_id}]);
  assert.deepEqual((await buscar(sin)).rows, []);
  assert.deepEqual((await buscar(otro)).rows, []);
  // La conexión de arranque sin variable solo necesita `laboratory_context` (fuera de RLS); `oidc_attempts` no tiene `laboratory_id` y tampoco entra.
  assert.ok((await sin.query('SELECT count(*)::int AS n FROM laboratory_context')).rows[0].n >= 1);
  const fuera = (await owner.query(`SELECT c.relname,c.relrowsecurity,
    EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND NOT a.attisdropped) AS con_laboratorio
    FROM pg_class c WHERE c.oid IN ('public.laboratory_context'::regclass,'public.oidc_attempts'::regclass) ORDER BY 1`)).rows;
  assert.deepEqual(fuera, [{relname: 'laboratory_context', relrowsecurity: false, con_laboratorio: false}, {relname: 'oidc_attempts', relrowsecurity: false, con_laboratorio: false}]);
});

test('bitácoras de Salud, Historial y Unidades: el runtime solo ve las marcas de su laboratorio; los certificados solo se leen con la variable', async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL session_replication_role='replica'");
    const marca = randomUUID();
    await c.query("INSERT INTO health_changes(laboratory_id,id,instance_started,transaction_id) VALUES($1,$2,pg_postmaster_start_time(),pg_current_xact_id())", [config.labId, 'rls:' + marca]);
    await c.query("INSERT INTO history_changes VALUES($1,pg_postmaster_start_time(),pg_current_xact_id()) ON CONFLICT DO NOTHING", [config.labId]);
    await c.query("INSERT INTO unit_changes VALUES($1,pg_postmaster_start_time(),pg_current_xact_id(),'global','00000000-0000-0000-0000-000000000000'::uuid) ON CONFLICT DO NOTHING", [config.labId]);
    const propias = {};
    for (const t of ['health_changes', 'history_changes', 'unit_changes', 'health_production_state', 'health_custody_state', 'health_material_state']) {
      propias[t] = (await c.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
    }
    for (const t of Object.keys(propias)) assert.ok(propias[t] >= 1, t);
    await c.query('GRANT INSERT ON public.health_changes, public.history_changes, public.unit_changes TO innovatech_api');
    await c.query('SET LOCAL ROLE innovatech_api');
    for (const [lab, esperado] of [['', false], [randomUUID(), false], [config.labId, true]]) {
      await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]);
      for (const t of Object.keys(propias)) {
        const n = (await c.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
        assert.equal(n, esperado ? propias[t] : 0, `${t} con variable «${lab}»`);
      }
    }
    // El runtime no escribe marcas de otro laboratorio (las escriben los disparadores SECURITY DEFINER del propietario).
    await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [config.labId]);
    for (const [tabla, sql, args] of [
      ['health_changes', "INSERT INTO health_changes(laboratory_id,id,instance_started,transaction_id) VALUES($1,$2,pg_postmaster_start_time(),pg_current_xact_id())", [randomUUID(), 'rls:x']],
      ['history_changes', 'INSERT INTO history_changes VALUES($1,pg_postmaster_start_time(),pg_current_xact_id())', [randomUUID()]],
      ['unit_changes', "INSERT INTO unit_changes VALUES($1,pg_postmaster_start_time(),pg_current_xact_id(),'global','00000000-0000-0000-0000-000000000000'::uuid)", [randomUUID()]]]) {
      await c.query('SAVEPOINT s');
      await assert.rejects(c.query(sql, args), {code: '42501', message: /row-level security/}, tabla);
      await c.query('ROLLBACK TO SAVEPOINT s');
    }
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});

test('todas las tablas de la tanda tienen RLS (sin FORCE) y una sola política del rol runtime', async () => {
  const filas = (await owner.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
      (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS politicas,
      (SELECT pg_get_expr(p.polqual,p.polrelid)||'|'||pg_get_expr(p.polwithcheck,p.polrelid) FROM pg_policy p WHERE p.polrelid=c.oid LIMIT 1) AS expr,
      (SELECT string_agg(DISTINCT r.rolname,',') FROM pg_policy p CROSS JOIN LATERAL unnest(p.polroles) o(oid) JOIN pg_roles r ON r.oid=o.oid
        WHERE p.polrelid=c.oid) AS roles
    FROM pg_class c WHERE ${TABLAS} ORDER BY 1`)).rows;
  assert.equal(filas.length, 48, `${filas.length} tablas`);
  assert.equal(TABLAS_TANDA.length, 48);
  for (const f of filas) {
    assert.equal(f.relrowsecurity, true, f.relname);
    assert.equal(f.relforcerowsecurity, false, f.relname);
    assert.equal(f.politicas, 1, f.relname);
    assert.equal(f.expr, '(laboratory_id = laboratorio_sesion())|(laboratory_id = laboratorio_sesion())', f.relname);
    assert.equal(f.roles, 'innovatech_api', f.relname);
  }
  for (const v of ['inventory_pending_demand', 'inventory_consumptions_net', 'inventory_purchase_receipt_lines_net', 'inventory_initial_load_lines_net']) {
    assert.ok((await owner.query('SELECT reloptions FROM pg_class WHERE oid=$1::regclass', ['public.' + v])).rows[0].reloptions?.includes('security_invoker=true'), v);
  }
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('v','m')")).rows[0].n, 4);
  for (const t of ['sites', 'users', 'user_identities', 'roles', 'role_permissions', 'settings_current']) {
    const propias = (await owner.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
    assert.ok(propias >= 1, `la semilla tiene filas en ${t}`);
    assert.equal((await sin.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} sin variable`);
    assert.equal((await otro.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} otro laboratorio`);
    assert.equal((await propio.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, propias, t);
  }
});

test('requisito (a): inventory_purchase_policy falla cerrado sin la variable o con otro laboratorio; con la propia da la política real', async () => {
  const lab = config.labId;
  const real = (await owner.query('SELECT public.inventory_purchase_policy($1) AS p', [lab])).rows[0].p;
  assert.ok(real && 'requiere_aprobacion' in real, 'el propietario (sin RLS) obtiene la política');
  assert.deepEqual((await propio.query('SELECT public.inventory_purchase_policy($1) AS p', [lab])).rows[0].p, real);
  for (const [nombre, pool] of [['sin variable', sin], ['otro laboratorio', otro]]) {
    await assert.rejects(pool.query('SELECT public.inventory_purchase_policy($1)', [lab]), {code: '42501', message: /la sesión no es la del laboratorio consultado/}, nombre);
  }
  // Con una configuración vigente distinta de la de fábrica, la política real es la que se lee (control de que el valor por omisión no se cuela).
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL session_replication_role='replica'");
    await c.query("UPDATE settings_versions SET payload=payload||'{\"requiere_aprobacion\":false}'::jsonb WHERE laboratory_id=$1 AND scope='inventario.compras'", [lab]);
    const existe = (await c.query("SELECT 1 FROM settings_current WHERE laboratory_id=$1 AND scope='inventario.compras'", [lab])).rowCount > 0;
    if (existe) assert.equal((await c.query('SELECT public.inventory_purchase_policy($1) AS p', [lab])).rows[0].p.requiere_aprobacion, false);
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});

test('requisito (a): los certificados de Salud (`*_valid`) no dan «válido» sin la variable; las funciones DEFINER siguen funcionando', async () => {
  const lab = config.labId;
  const valida = pool => pool.query(`SELECT public.health_production_valid($1) AS produccion,public.health_custody_valid($1) AS custodia,
    public.health_material_valid($1) AS material,public.history_change_valid() AS historial,public.unit_change_valid() AS unidades`, [lab]).then(r => r.rows[0]);
  const vigentes = {produccion: true, custodia: true, material: true, historial: true, unidades: true};
  assert.deepEqual(await valida(owner), vigentes);
  assert.deepEqual(await valida(propio), vigentes);
  // Sin variable o con otro laboratorio, los tres certificados por laboratorio (SECURITY INVOKER) no se ven y dan falso: cerrado, nunca «válido».
  // Historial y Unidades son SECURITY DEFINER: comparan huellas del catálogo con el certificado y siguen vigentes para cualquier sesión.
  for (const pool of [sin, otro]) assert.deepEqual(await valida(pool), {produccion: false, custodia: false, material: false, historial: true, unidades: true});
  // Los `*_refresh` (DEFINER) escriben los hechos de Salud con RLS encendido aunque el llamador no tenga la variable: el disparador de
  // las tablas vigiladas los llama dentro de la escritura (cubierto por las suites de Producción, Inventario y Salud); aquí, que existen
  // como DEFINER del propietario y no del runtime.
  const refrescos = (await owner.query(`SELECT proname,prosecdef,pg_get_userbyid(proowner) AS dueno FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname IN ('health_production_refresh','health_custody_refresh','health_material_refresh') ORDER BY 1`)).rows;
  assert.deepEqual(refrescos, ['health_custody_refresh', 'health_material_refresh', 'health_production_refresh'].map(proname => ({proname, prosecdef: true, dueno: 'innovatech_owner'})));
});

test('las huellas de Salud incluyen RLS: apagar RLS en una tabla vigilada cambia solo las huellas que la vigilan', async () => {
  const huellas = {production: 'health_production_fingerprint', custody: 'health_custody_fingerprint', material: 'health_material_fingerprint',
    demand: 'inventory_demand_original_fingerprint', history: 'history_change_fingerprint', unit: 'unit_change_fingerprint'};
  // Medido tabla por tabla al construir la 249. Las demás tablas de la tanda no están vigiladas y no mueven ninguna huella.
  const medido = {
    attachments: ['unit'], sites: ['unit'], staff_members: ['unit'], users: ['unit'], unit_changes: ['unit'],
    health_production_facts: ['production'], health_production_state: ['production'],
    health_custody_consumption: ['custody'], health_custody_delivery: ['custody'], health_custody_state: ['custody'],
    health_material_facts: ['material', 'unit'], health_material_keys: ['material', 'unit'], health_material_state: ['material', 'unit'],
    history_changes: ['history'], history_new_orders: ['history']};
  const antes = {};
  for (const [k, f] of Object.entries(huellas)) {
    antes[k] = (await owner.query(`SELECT public.${f}() AS h`)).rows[0].h;
    assert.match(antes[k], /^[0-9a-f]{32}$/, k);
  }
  const tablas = (await owner.query(`SELECT c.relname FROM pg_class c WHERE ${TABLAS} ORDER BY 1`)).rows.map(r => r.relname);
  const c = await owner.connect();
  try {
    for (const tabla of tablas) {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout='2s'");
      await c.query(`ALTER TABLE public.${tabla} DISABLE ROW LEVEL SECURITY`);
      const cambiadas = [];
      for (const [k, f] of Object.entries(huellas)) {
        if ((await c.query(`SELECT public.${f}() AS h`)).rows[0].h !== antes[k]) cambiadas.push(k);
      }
      await c.query('ROLLBACK');
      assert.deepEqual(cambiadas.sort(), (medido[tabla] ?? []).slice().sort(), tabla);
    }
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  // Quitar la política de una tabla vigilada invalida el certificado correspondiente (falla cerrado).
  for (const [tabla, certificado] of [['health_production_state', 'health_production_valid'], ['health_custody_state', 'health_custody_valid'],
    ['health_material_state', 'health_material_valid'], ['history_changes', 'history_change_valid'], ['history_change_days', 'history_change_valid'], ['sites', 'unit_change_valid']]) {
    await c.query('BEGIN');
    await c.query("SET LOCAL lock_timeout='2s'");
    await c.query(`DROP POLICY rls_laboratorio ON public.${tabla}`);
    const args = certificado.startsWith('health_') ? '$1' : '';
    const r = (await c.query(`SELECT public.${certificado}(${args}) AS v`, args ? [config.labId] : [])).rows[0].v;
    await c.query('ROLLBACK');
    assert.equal(r, false, `${tabla}: sin política ${certificado} da falso`);
  }
});

test('ninguna tabla con laboratory_id queda sin RLS salvo las excepciones justificadas (ninguna)', async () => {
  const sinRls = (await owner.query(`SELECT c.relname FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') AND NOT c.relrowsecurity
    AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND NOT a.attisdropped) ORDER BY 1`)).rows.map(r => r.relname);
  assert.deepEqual(sinRls, EXCEPCIONES, 'tablas con laboratory_id sin RLS y fuera de la lista de excepciones justificadas');
  // Y todas las que tienen RLS tienen su política (una tabla con RLS y sin política queda cerrada para el runtime).
  const sinPolitica = (await owner.query(`SELECT c.relname FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') AND c.relrowsecurity
    AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND NOT a.attisdropped)
    AND NOT EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid) ORDER BY 1`)).rows.map(r => r.relname);
  assert.deepEqual(sinPolitica, []);
  const total = (await owner.query(`SELECT count(*)::int AS n FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') AND c.relrowsecurity
    AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND NOT a.attisdropped)`)).rows[0].n;
  assert.equal(total, 305, 'las 305 tablas (257 borra dos; 261 agrega capture_order_commercial_entries; 264 history_change_days; 267 inventory_receipt_differences; 268 las cinco de la devolución al proveedor; 277 inventory_difference_reviews; 278 inventory_loss_allocations) con laboratory_id tienen RLS');
  assert.equal((await owner.query("SELECT relrowsecurity FROM pg_class WHERE oid='public.laboratory_context'::regclass")).rows[0].relrowsecurity, false);
});
