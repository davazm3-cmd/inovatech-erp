import assert from 'node:assert/strict';
import {test, after} from 'node:test';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {cargarConfig, ownerDb, LAB_ID} from '../src/config.js';
import {dbConLaboratorio} from '../src/conexiones.js';
import {migrate} from '../src/migrate.js';
import {seed} from '../src/seed.js';
import {APPLICATION_ID, readMigrations, runtimePrivilegeDrift} from '../src/database-identity.js';

// Identidad de la base, pertenencia e historial del migrador y la semilla. Solo en el clúster DESECHABLE de
// dev/compose.erp-aislado.yml (node dev/erp/pruebas-aisladas.mjs): crea bases y, al final, un rol global.
const base = cargarConfig();
if (base.environment !== 'desarrollo' || base.db.port !== 55441 || base.db.database !== 'innovatech_erp_local') {
  throw new Error('Estas pruebas alteran el clúster: solo con node dev/erp/pruebas-aisladas.mjs (clúster desechable).');
}
const admin = new pg.Pool(ownerDb(base));
const suffix = randomBytes(4).toString('hex');
const pools = [];
const quote = value => '"' + value.replaceAll('"', '""') + '"';
after(async () => { await Promise.all(pools.map(p => p.end())); await admin.end(); });

async function fixture(label) {
  const database = `${base.db.database}_test_${label}_${suffix}`;
  // Each test creates a NEW database in the new local cluster. Never drop/reuse a DB.
  await admin.query(`CREATE DATABASE ${quote(database)} TEMPLATE template0`);
  const config = {...base, db: {...base.db, database}};
  const db = new pg.Pool(ownerDb(config));
  pools.push(db);
  console.log(`Fixture conservado: ${database}`);
  return {config, db};
}

async function snapshot(db) {
  const schema = (await db.query(`SELECT n.nspname,c.relname,c.relkind,c.relowner::text,c.relacl::text,
    coalesce((SELECT jsonb_agg(jsonb_build_array(a.attname,a.atttypid::text,a.attnotnull,a.attnum,a.attacl::text) ORDER BY a.attnum)
      FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),'[]'::jsonb) AS columns
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_' ORDER BY n.nspname,c.relname`)).rows;
  const data = [];
  for (const table of schema.filter(t => ['r','p'].includes(t.relkind))) {
    const rows = (await db.query(`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) AS rows
      FROM ${quote(table.nspname)}.${quote(table.relname)} t`)).rows[0].rows;
    data.push([table.nspname,table.relname,rows]);
  }
  const namespaces = (await db.query("SELECT nspname,nspowner::text,nspacl::text FROM pg_namespace ORDER BY nspname")).rows;
  const functions = (await db.query(`SELECT n.nspname,p.proname,pg_get_functiondef(p.oid) AS definition,p.proacl::text
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_' ORDER BY n.nspname,p.proname`)).rows;
  const roles = (await db.query('SELECT rolname,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,rolinherit,rolcanlogin FROM pg_roles ORDER BY rolname')).rows;
  const grants = (await db.query('SELECT to_jsonb(m) AS membership FROM pg_auth_members m ORDER BY roleid,member,grantor')).rows;
  const defaults = (await db.query('SELECT defaclrole::text,defaclnamespace::text,defaclobjtype,defaclacl::text FROM pg_default_acl ORDER BY oid')).rows;
  return {schema,data,namespaces,functions,roles,grants,defaults};
}

async function rejectUnchanged({config,db}, expected) {
  for (const [name, command] of [['migrador',migrate],['semilla',seed]]) {
    const before = await snapshot(db);
    await assert.rejects(command(config), expected, name);
    assert.deepEqual(await snapshot(db), before, `${name} no altera esquema, datos ni permisos`);
  }
}

async function marker(db, config, overrides = {}) {
  await db.query(`CREATE TABLE innovatech_database_identity(singleton boolean, application_id text,
    environment_id text, format_version integer, database_name text)`);
  await db.query('INSERT INTO innovatech_database_identity VALUES(true,$1,$2,$3,$4)', [
    overrides.app ?? APPLICATION_ID, overrides.environment ?? 'desarrollo',
    overrides.version ?? 1, overrides.database ?? config.db.database,
  ]);
}
async function history(db, rows) {
  await db.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz DEFAULT now())');
  for (const row of rows) await db.query('INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',[row.name,row.sha256]);
}

test('caso negativo del auditor: schema_migrations genérico + datos ajenos no acreditan pertenencia', async () => {
  const f = await fixture('auditor');
  await history(f.db,[{name:'999_foreign.sql',sha256:'auditoria_ajena'}]);
  await f.db.query("CREATE TABLE foreign_business(id integer PRIMARY KEY, dato text); INSERT INTO foreign_business VALUES(1,'SINTETICO AJENO CONSERVAR')");
  await rejectUnchanged(f,/PERTENENCIA_AUSENTE/);
});

test('nombres de tablas conocidos sin marcador no son adopción ni autorización de semilla', async () => {
  const f = await fixture('known_names');
  await f.db.query('CREATE TABLE laboratory_context(id uuid); CREATE TABLE users(id uuid)');
  await rejectUnchanged(f,/PERTENENCIA_AUSENTE/);
});

for (const [label,sql] of [
  ['function', "CREATE FUNCTION public.foreign_function() RETURNS integer LANGUAGE sql AS 'SELECT 1'"],
  ['sequence', 'CREATE SEQUENCE public.foreign_sequence'],
  ['schema', 'CREATE SCHEMA foreign_schema'],
  ['type', "CREATE TYPE public.foreign_type AS ENUM ('SINTETICO')"],
]) test(`base no vacía por ${label}: ni migrador ni semilla inicializan marcador`, async () => {
  const f=await fixture(label); await f.db.query(sql); await rejectUnchanged(f,/PERTENENCIA_AUSENTE/);
});

for (const [label,overrides] of [
  ['app',{app:'otra-aplicacion'}],['environment',{environment:'otro-entorno'}],
  ['version',{version:99}],['database',{database:'otra_base'}],
]) test(`marcador incompatible (${label}) se rechaza sin cambios`,async()=>{
  const f=await fixture(label); await marker(f.db,f.config,overrides);
  await history(f.db,await readMigrations());
  await rejectUnchanged(f,/PERTENENCIA_INCOMPATIBLE/);
});

for (const variant of ['foreign','hash','empty','missing']) test(`historial ${variant} se rechaza antes de modificar`,async()=>{
  const f=await fixture(variant); await marker(f.db,f.config);
  const migrations=await readMigrations();
  if(variant==='foreign') await history(f.db,[...migrations,{name:'999_foreign.sql',sha256:'extranjero'}]);
  if(variant==='hash') await history(f.db,[{name:migrations[0].name,sha256:'no_corresponde'}]);
  if(variant==='empty') await history(f.db,[]);
  await rejectUnchanged(f,variant==='missing'?/PERTENENCIA_INCOMPATIBLE/:/HISTORIAL_INCOMPATIBLE/);
});

test('semilla no inicializa ni siquiera una base vacía; migrador+semilla propios son repetibles',async()=>{
  const f=await fixture('own');
  const empty=await snapshot(f.db);
  await assert.rejects(seed(f.config),/PERTENENCIA_AUSENTE/);assert.deepEqual(await snapshot(f.db),empty);
  await migrate(f.config); await seed(f.config);
  const m=(await f.db.query('SELECT * FROM innovatech_database_identity')).rows[0];
  assert.equal(m.application_id,APPLICATION_ID);assert.equal(m.environment_id,'desarrollo');
  assert.equal(m.database_name,f.config.db.database);
  // La semilla de desarrollo corrió: usuarios y catálogo de ejemplo presentes.
  const usuarios=(await f.db.query('SELECT count(*)::int AS n FROM users')).rows[0].n;
  assert.ok(usuarios>0);
  assert.ok((await f.db.query('SELECT count(*)::int AS n FROM catalog_items')).rows[0].n>0);
  const seeded=await snapshot(f.db);
  await migrate(f.config);await seed(f.config);assert.deepEqual(await snapshot(f.db),seeded);

  // Unknown tables added later receive no runtime ACL, including on repeated migrate/seed.
  await f.db.query("CREATE TABLE foreign_business(id integer, dato text); INSERT INTO foreign_business VALUES(1,'SINTETICO AJENO')");
  await migrate(f.config);await seed(f.config);
  const runtime=new pg.Pool(f.config.db);
  try {
    for (const sql of ['SELECT * FROM foreign_business',
      "INSERT INTO foreign_business(dato) VALUES('SINTETICO')",
      "UPDATE foreign_business SET dato='SINTETICO'", 'DELETE FROM foreign_business', 'TRUNCATE foreign_business']) {
      await assert.rejects(runtime.query(sql),e=>e.code==='42501');
    }
    await assert.rejects(runtime.query('SELECT * FROM schema_migrations'),e=>e.code==='42501');
    await assert.rejects(runtime.query('SELECT * FROM innovatech_database_identity'),e=>e.code==='42501');
    // Desde la 249 `users` tiene RLS: sin la variable de sesión el runtime ve 0 filas; con el laboratorio fijado ve las mismas que el propietario.
    assert.equal((await runtime.query('SELECT count(*)::int AS n FROM users')).rows[0].n,0);
    const conLab=new pg.Pool(dbConLaboratorio(f.config.db,LAB_ID));
    try {assert.equal((await conLab.query('SELECT count(*)::int AS n FROM users')).rows[0].n,usuarios);} finally {await conLab.end();}
    // El catálogo efectivo del runtime coincide exactamente con el contrato escrito a mano (runtime-privileges.js) y no
    // incluye la tabla ajena ni las internas del migrador.
    const effective=(await f.db.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND has_table_privilege('innovatech_api',c.oid,'SELECT') ORDER BY c.relname`)).rows.map(r=>r.relname);
    for (const t of ['foreign_business','schema_migrations','innovatech_database_identity']) assert.ok(!effective.includes(t),t);
    const rol=(await f.db.query("SELECT oid FROM pg_roles WHERE rolname='innovatech_api'")).rows[0].oid;
    assert.deepEqual(await runtimePrivilegeDrift(f.db,rol),{extra:[],missing:[],triggers:[]});
    assert.equal((await f.db.query('SELECT count(*)::int AS n FROM pg_default_acl')).rows[0].n,0);
    assert.equal((await f.db.query("SELECT count(*)::int AS n FROM pg_auth_members WHERE member='innovatech_api'::regrole")).rows[0].n,0);
    // INSERT/UPDATE needed by the full capture path are covered by the unchanged API suite.
  } finally { await runtime.end(); }
});

test('el migrador usa un plazo propio sin cambiar el límite de consultas de la API',async()=>{
  const f=await fixture('migration_timeout');
  const config={...f.config,db:{...f.config.db,statement_timeout:1}};
  await migrate(config);
  assert.equal(config.db.statement_timeout,1);
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n,(await readMigrations()).length);
});

test('marcador propio no legitima lectura ajena por PUBLIC ni privilegios por defecto',async()=>{
  const f=await fixture('wide_acl');await migrate(f.config);await seed(f.config);
  await f.db.query('CREATE TABLE foreign_business(id integer); GRANT SELECT ON foreign_business TO PUBLIC');
  await rejectUnchanged(f,/PERMISOS_INCOMPATIBLES/);
  // Remove only this test's grant to exercise a separate ambient-default-ACL rejection.
  await f.db.query('REVOKE SELECT ON foreign_business FROM PUBLIC; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO innovatech_api');
  await rejectUnchanged(f,/PERMISOS_INCOMPATIBLES/);
});

test('destinos anteriores/no locales son rechazados antes de conectar',async()=>{
  for (const db of [{...base.db,port:5432},{...base.db,host:'example.invalid'},{...base.db,database:'innovatech_alta_local'},{...base.db,database:'innovatech_alta_local_v2'}]) {
    await assert.rejects(migrate({...base,db}),/DESTINO_NO_AUTORIZADO/);
    await assert.rejects(seed({...base,db}),/DESTINO_NO_AUTORIZADO/);
  }
});

// Exercise actual runtime statements without retaining their data changes. ACLs, roles,
// memberships and the fixture itself remain intact, including after preflight rejection.
async function effectiveForeignPrivileges(db) {
  return (await db.query(`SELECT
    has_table_privilege('innovatech_api','foreign_synthetic_data','SELECT') AS select_table,
    has_table_privilege('innovatech_api','foreign_synthetic_data','INSERT') AS insert_table,
    has_table_privilege('innovatech_api','foreign_synthetic_data','UPDATE') AS update_table,
    has_table_privilege('innovatech_api','foreign_synthetic_data','DELETE') AS delete_table,
    has_table_privilege('innovatech_api','foreign_synthetic_data','TRUNCATE') AS truncate_table,
    has_any_column_privilege('innovatech_api','foreign_synthetic_data','SELECT') AS select_column,
    has_any_column_privilege('innovatech_api','foreign_synthetic_data','INSERT') AS insert_column,
    has_any_column_privilege('innovatech_api','foreign_synthetic_data','UPDATE') AS update_column`)).rows[0];
}
async function runtimeStatement(config, sql) {
  const runtime = new pg.Client(config.db);
  await runtime.connect();
  try {
    await runtime.query('BEGIN');
    const result = await runtime.query(sql);
    assert.ok(result.rowCount > 0 || result.command === 'TRUNCATE');
  } finally { await runtime.query('ROLLBACK'); await runtime.end(); }
}
async function foreignFixture(label) {
  const f = await fixture(label);
  await migrate(f.config); await seed(f.config);
  await f.db.query("CREATE TABLE foreign_synthetic_data(id integer, dato text); INSERT INTO foreign_synthetic_data VALUES(1,'SINTETICO CONSERVAR')");
  return f;
}
const foreignCases = [
  ['public_insert', 'INSERT', 'PUBLIC', 'insert_table', "INSERT INTO foreign_synthetic_data VALUES(2,'SINTETICO')"],
  ['direct_update', 'UPDATE', 'innovatech_api', 'update_table', "UPDATE foreign_synthetic_data SET dato='SINTETICO CAMBIO'"],
  ['public_delete', 'DELETE', 'PUBLIC', 'delete_table', 'DELETE FROM foreign_synthetic_data'],
  ['direct_truncate', 'TRUNCATE', 'innovatech_api', 'truncate_table', 'TRUNCATE foreign_synthetic_data'],
  ['column_insert', 'INSERT(dato)', 'PUBLIC', 'insert_column', "INSERT INTO foreign_synthetic_data(dato) VALUES('SINTETICO')"],
  ['column_update', 'UPDATE(dato)', 'innovatech_api', 'update_column', "UPDATE foreign_synthetic_data SET dato='SINTETICO CAMBIO'"],
  ['column_select', 'SELECT(dato)', 'PUBLIC', 'select_column', 'SELECT dato FROM foreign_synthetic_data'],
];
for (const [label, grant, grantee, effectiveKey, statement] of foreignCases) {
  test(`permiso ajeno ${label}: rechazo no revoca el privilegio efectivo`, async () => {
    const f = await foreignFixture(label);
    await f.db.query(`GRANT ${grant} ON foreign_synthetic_data TO ${grantee}`);
    const before = await effectiveForeignPrivileges(f.db);
    assert.equal(before.select_table, false, 'sin SELECT de tabla');
    assert.equal(before[effectiveKey], true);
    if (label.startsWith('column_')) assert.equal(before[effectiveKey.replace('_column','_table')], false);
    await runtimeStatement(f.config, statement);
    await rejectUnchanged(f, /PERMISOS_INCOMPATIBLES: acceso runtime fuera/);
    assert.deepEqual(await effectiveForeignPrivileges(f.db), before);
    await runtimeStatement(f.config, statement); // rejection must not be misreported as remediation
  });
}

for (const privilege of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) {
  test(`default ACL ${privilege}: rechazo antes de crear una tabla futura`, async () => {
    const f = await fixture(`default_${privilege.toLowerCase()}`);
    await migrate(f.config); await seed(f.config);
    await f.db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ${privilege} ON TABLES TO PUBLIC`);
    // No materialized foreign table yet: defaults must be checked independently.
    await rejectUnchanged(f, /PERMISOS_INCOMPATIBLES: privilegios por defecto/);
  });
}

// Last: membership is cluster-wide and intentionally retained in this negative cluster.
// Run the API suite BEFORE this suite; do not reuse this cluster as a compatible runtime.
test('escritura ajena heredada: privilegio efectivo y membresía permanecen tras rechazo', async () => {
  const f = await foreignFixture('inherited_insert');
  const withoutForeignAccess = await fixture('membership_only');
  await migrate(withoutForeignAccess.config); await seed(withoutForeignAccess.config);
  const role = `foreign_writer_${suffix}`;
  await f.db.query(`CREATE ROLE ${quote(role)} NOLOGIN; GRANT INSERT ON foreign_synthetic_data TO ${quote(role)}; GRANT ${quote(role)} TO innovatech_api`);
  const before = await effectiveForeignPrivileges(f.db);
  assert.equal(before.select_table, false);
  assert.equal(before.insert_table, true);
  await runtimeStatement(f.config, "INSERT INTO foreign_synthetic_data VALUES(2,'SINTETICO HEREDADO')");
  await rejectUnchanged(f, /PERMISOS_INCOMPATIBLES: acceso runtime fuera/);
  assert.deepEqual(await effectiveForeignPrivileges(f.db), before);
  await runtimeStatement(f.config, "INSERT INTO foreign_synthetic_data VALUES(2,'SINTETICO HEREDADO')");
  await rejectUnchanged(withoutForeignAccess, /PERMISOS_INCOMPATIBLES: runtime hereda otros roles/);
});
