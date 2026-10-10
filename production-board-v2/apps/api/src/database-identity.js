import {readdir, readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {expectedRuntimePrivileges,modernRuntimeTables,TABLE_PRIVILEGES,COLUMN_PRIVILEGES} from './runtime-privileges.js';

export const APPLICATION_ID = 'innovatech-orders-backend';
const MARKER_VERSION = 1;

export function assertAdminTarget(config) {
  if (config.environment === 'desarrollo') {
    // Puerto loopback ajustable (validado en config.js) y solo la base de desarrollo o sus bases de prueba.
    if (config.db.host !== '127.0.0.1' || !Number.isInteger(config.db.port) || config.db.port < 1024 || config.db.port === 5432 ||
        !/^innovatech_erp_local(?:_test_[a-z0-9_]{1,40})?$/.test(config.db.database)) {
      throw new Error('DESTINO_NO_AUTORIZADO: en desarrollo, solo la base local erp y sus bases de prueba.');
    }
    return;
  }
  // Producción: el destino lo da la configuración; la base se reconoce por su marcador (entorno 'produccion').
  if (config.environment !== 'produccion' || !config.db.host || !config.db.database || /^innovatech_erp_local/.test(config.db.database)) {
    throw new Error('DESTINO_NO_AUTORIZADO: entorno o base de producción inválidos.');
  }
}

export async function readMigrations() {
  const directory = new URL('../migrations/', import.meta.url);
  const names = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
  if (!names.length) throw new Error('HISTORIAL_INCOMPATIBLE: no hay migraciones propias.');
  return Promise.all(names.map(async name => {
    const sql = await readFile(new URL(name, directory), 'utf8');
    return {name, sql, sha256: createHash('sha256').update(sql).digest('hex')};
  }));
}

// Versión del esquema al arrancar la API (H-29, OPE-04), con las credenciales del runtime: la base debe tener exactamente
// las migraciones de este código, con sus huellas. El runtime solo lee esa lista por la función de 058; nada más.
// Sin coincidencia exacta, la API no arranca y dice qué hacer (migrar o desplegar el código que corresponde).
export async function verificarVersionEsquema(db, migrations = null) {
  migrations ??= await readMigrations();
  let aplicadas;
  try {
    aplicadas = (await db.query('SELECT name,sha256 FROM public.schema_migrations_applied()')).rows;
  } catch (e) {
    if (e?.code !== '42883' && e?.code !== '42501') throw e;
    throw new Error(`ESQUEMA_PENDIENTE: la base no informa su versión (falta 058_version_esquema.sql). Ejecute npm run migrar antes de arrancar la API (el código trae ${migrations.length} migraciones; la última es ${migrations.at(-1).name}).`);
  }
  const distinta = aplicadas.findIndex((row, i) => row.name !== migrations[i]?.name || row.sha256 !== migrations[i]?.sha256);
  if (distinta >= 0) {
    const row = aplicadas[distinta];
    throw new Error(migrations[distinta]
      ? `ESQUEMA_INCOMPATIBLE: la migración ${row.name} de la base no coincide con ${migrations[distinta].name} del código (nombre o huella). No se arranca: despliegue el código que corresponde a esta base.`
      : `ESQUEMA_MAS_NUEVO: la base tiene ${aplicadas.length - migrations.length} migración(es) que este código no conoce (primera: ${row.name}). No se arranca: ¿es una versión anterior del código? Despliegue la versión que corresponde a la base o restaure la base anterior.`);
  }
  if (aplicadas.length < migrations.length) {
    const faltan = migrations.slice(aplicadas.length).map(m => m.name);
    throw new Error(`ESQUEMA_PENDIENTE: faltan ${faltan.length} migración(es) en la base (${faltan.slice(0, 3).join(', ')}${faltan.length > 3 ? ', …' : ''}). Ejecute npm run migrar antes de arrancar la API.`);
  }
  return {aplicadas: aplicadas.length, ultima: aplicadas.at(-1)?.name ?? null};
}

// Fresh means no user objects in ANY non-system schema, no additional schema/extension,
// large object, event trigger or default ACL. Standard public + plpgsql are allowed.
// A generic migration table (even empty), a view or a function makes the DB nonempty.
async function isEmpty(client) {
  const result = await client.query(`SELECT
    NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname !~ '^pg_')
    AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_')
    AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_')
    AND NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_')
    AND NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname <> 'plpgsql')
    AND NOT EXISTS (SELECT 1 FROM pg_largeobject_metadata)
    AND NOT EXISTS (SELECT 1 FROM pg_event_trigger)
    AND NOT EXISTS (SELECT 1 FROM pg_default_acl)
    AS empty`);
  return result.rows[0].empty;
}

// Read-only preflight shared by migrator and seed. Caller holds the same advisory lock
// in a transaction. Nothing is bootstrapped until all preflight checks have succeeded.
export async function checkDatabaseIdentity(client, config, migrations, {allowEmpty = false} = {}) {
  assertAdminTarget(config);
  const actual = (await client.query('SELECT current_database() AS name, current_user AS owner')).rows[0];
  if (actual.name !== config.db.database || actual.owner !== 'innovatech_owner') {
    throw new Error('DESTINO_NO_AUTORIZADO: conexión distinta del destino local previsto.');
  }
  const objects = (await client.query(`SELECT
    to_regclass('public.innovatech_database_identity') AS marker,
    to_regclass('public.schema_migrations') AS history`)).rows[0];
  if (!objects.marker) {
    if (allowEmpty && await isEmpty(client)) return {fresh: true, applied: 0};
    throw new Error('PERTENENCIA_AUSENTE: base no inicializada por esta aplicación/entorno. No se adopta.');
  }
  // Ordinary tables only: never interpret a similarly named view as proof of ownership.
  const metadata = await client.query(`SELECT c.relname,c.relkind,pg_get_userbyid(c.relowner) AS owner
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('innovatech_database_identity','schema_migrations')`);
  if (!objects.history || metadata.rowCount !== 2 || metadata.rows.some(r => r.relkind !== 'r' || r.owner !== actual.owner)) {
    throw new Error('PERTENENCIA_INCOMPATIBLE: marcador/historial no son tablas propias.');
  }
  let marker, history;
  try {
    marker = (await client.query('SELECT * FROM public.innovatech_database_identity')).rows;
    history = (await client.query('SELECT name,sha256 FROM public.schema_migrations ORDER BY name')).rows;
  } catch {
    throw new Error('PERTENENCIA_INCOMPATIBLE: estructura de marcador/historial incorrecta.');
  }
  if (marker.length !== 1 || marker[0].singleton !== true || marker[0].application_id !== APPLICATION_ID ||
      marker[0].environment_id !== config.environment || marker[0].format_version !== MARKER_VERSION ||
      marker[0].database_name !== actual.name) {
    throw new Error('PERTENENCIA_INCOMPATIBLE: aplicación, entorno, versión o base distintos.');
  }
  if (!history.length || history.length > migrations.length || history.some((row, i) =>
    row.name !== migrations[i]?.name || row.sha256 !== migrations[i]?.sha256)) {
    throw new Error('HISTORIAL_INCOMPATIBLE: solo se acepta el prefijo íntegro de migraciones propias y sus huellas.');
  }
  return {fresh: false, applied: history.length};
}

export async function initializeIdentity(client, config) {
  // Only called by the migrator after fresh=true, in the same transaction as its DDL.
  await client.query(`CREATE TABLE public.innovatech_database_identity (
    singleton boolean PRIMARY KEY CHECK(singleton), application_id text NOT NULL,
    environment_id text NOT NULL, format_version integer NOT NULL, database_name text NOT NULL
  )`);
  await client.query('INSERT INTO public.innovatech_database_identity VALUES(true,$1,$2,$3,$4)',
    [APPLICATION_ID, config.environment, MARKER_VERSION, config.db.database]);
  await client.query(`CREATE TABLE public.schema_migrations (
    name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
  )`);
}

// Do not repair ambient/elevated permissions by revoking someone else's ACLs.
// Reject them before migration/seed changes; a new dedicated cluster needs none.
export async function checkRuntimePrivilegeBoundary(client) {
  const role = (await client.query(`SELECT oid,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls
    FROM pg_roles WHERE rolname='innovatech_api'`)).rows[0];
  if (role && (role.rolsuper || role.rolcreaterole || role.rolcreatedb || role.rolreplication || role.rolbypassrls)) {
    throw new Error('PERMISOS_INCOMPATIBLES: runtime privilegiado.');
  }
  // All custom defaults remain incompatible, even before they materialize on a table.
  // Do not narrow this to SELECT or to a named ACL grantee.
  if ((await client.query('SELECT 1 FROM pg_default_acl')).rowCount) {
    throw new Error('PERMISOS_INCOMPATIBLES: privilegios por defecto personalizados.');
  }
  if (role) {
    // 019+: tablas propias declaradas en src/privilegios/ para las migraciones ya aplicadas.
    const history = (await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present")).rows[0].present
      ? (await client.query('SELECT name FROM public.schema_migrations')).rows.map(r => r.name) : [];
    const modern = modernRuntimeTables(history);
    // 001 retira TEMPORARY a PUBLIC: una tabla temporal podría suplantar a una tabla que una función privilegiada nombra sin
    // esquema. Una base nueva lo concede por omisión, así que solo se exige cuando 001 ya está aplicada.
    if (history.includes('001_capture.sql') &&
        (await client.query("SELECT has_database_privilege($1::oid,current_database(),'TEMPORARY') AS t", [role.oid])).rows[0].t) {
      throw new Error('PERMISOS_INCOMPATIBLES: el runtime puede crear tablas temporales.');
    }
    // PostgreSQL resolves direct, PUBLIC and inherited grants. Table privileges alone
    // miss column-only grants; DELETE/TRUNCATE have no column-level equivalents.
    const exposed = await client.query(`SELECT n.nspname,c.relname FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      AND c.relkind IN ('r','p','v','m','f')
      AND (
        ((has_table_privilege($1::oid,c.oid,'SELECT')
          OR has_any_column_privilege($1::oid,c.oid,'SELECT'))
          AND NOT (n.nspname='public' AND c.relname=ANY($2::text[] || $4::text[])))
        OR ((has_table_privilege($1::oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')
          OR has_any_column_privilege($1::oid,c.oid,'INSERT,UPDATE'))
          AND NOT (n.nspname='public' AND c.relname=ANY($2::text[] || $3::text[] || $4::text[])))
        -- Exact SELECT,INSERT tables: anything beyond those two privileges is exposure.
        OR (n.nspname='public' AND c.relname=ANY($4::text[])
          AND (has_table_privilege($1::oid,c.oid,'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            OR has_any_column_privilege($1::oid,c.oid,'UPDATE,REFERENCES')))
      )`, [role.oid, [
      'laboratory_context','users','user_identities','dentists','user_dentist_links',
      'user_grants','user_roles','role_permissions','sessions','oidc_attempts',
      'catalog_items','catalog_item_versions','orders','order_header_versions',
      'works','work_versions','operations',
      'customers','customer_dentists','order_contexts','order_context_grants','order_context_orders',
      'manual_payment_grant_state','manual_payment_grant_operations','manual_payment_grant_events',
      // 006: inventory catalog and ledgers are readable; business_events becomes a readable outbox.
      'commands','warehouses','skus','stock_lots','recipe_versions','recipes','recipe_lines',
      'stock_movements','stock_balances','stock_reservations','business_events','event_deliveries',
      'event_resolutions','resume_audit','resolution_rectifications','surtido_intent_closures','stock_receptions','recepcion_intent_closures',
      ...modern.read,
    ], ['work_assignments', ...modern.write],
      // 018: exactly SELECT,INSERT on resolution intent closures (GRANT in 018_resolution_intent_closures.sql).
      ['resolucion_intent_closures']]);
    // work_assignments is append-only: INSERT without expanding the read set.
    if (exposed.rowCount) throw new Error('PERMISOS_INCOMPATIBLES: acceso runtime fuera de las tablas propias necesarias.');
    // Exact contract (runtime-privileges.js, transcribed from the GRANTs, never derived from this catalog):
    // every effective privilege on public relations/sequences must be declared, every declared one present,
    // and every guarding trigger present and enabled. Direct, PUBLIC and inherited grants all count.
    const drift = await runtimePrivilegeDrift(client, role.oid);
    if (drift.extra.length) throw new Error(`PERMISOS_INCOMPATIBLES: privilegio runtime no declarado: ${drift.extra.join(', ')}.`);
    if (drift.missing.length) throw new Error(`PERMISOS_INCOMPATIBLES: privilegio runtime declarado ausente: ${drift.missing.join(', ')}.`);
    if (drift.triggers.length) throw new Error(`PERMISOS_INCOMPATIBLES: disparador de protección ausente o deshabilitado: ${drift.triggers.join(', ')}.`);
    // Keep the stricter no-membership boundary even when no foreign access exists.
    if ((await client.query('SELECT 1 FROM pg_auth_members WHERE member=$1', [role.oid])).rowCount) {
      throw new Error('PERMISOS_INCOMPATIBLES: runtime hereda otros roles.');
    }
    if ((await client.query('SELECT 1 FROM pg_database WHERE datname=current_database() AND datdba=$1', [role.oid])).rowCount) {
      throw new Error('PERMISOS_INCOMPATIBLES: runtime propietario de base.');
    }
  }
  const publicAcl = await client.query(`SELECT 1 FROM pg_namespace n,
    LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
    WHERE n.nspname='public' AND a.privilege_type='CREATE' AND (a.grantee=0 OR a.grantee=$1)`, [role?.oid ?? 0]);
  if (publicAcl.rowCount) throw new Error('PERMISOS_INCOMPATIBLES: CREATE general en public.');
}

// Effective runtime privileges against the explicit contract for the migrations applied in this database.
export async function runtimePrivilegeDrift(client, roleOid) {
  const history = (await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present")).rows[0].present
    ? (await client.query('SELECT name FROM public.schema_migrations')).rows.map(r => r.name) : [];
  const expected = expectedRuntimePrivileges(history);
  const rows = (await client.query(`SELECT c.relname,c.relkind,p.privilege,
      CASE WHEN c.relkind='S' THEN has_sequence_privilege($1::oid,c.oid,p.privilege)
        WHEN p.privilege=ANY($3::text[]) THEN has_table_privilege($1::oid,c.oid,p.privilege) ELSE false END AS granted
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN unnest($2::text[]) AS p(privilege)
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')
      AND (c.relkind<>'S' OR p.privilege IN ('SELECT','UPDATE','USAGE'))`,
    [roleOid, [...TABLE_PRIVILEGES, 'USAGE'], TABLE_PRIVILEGES])).rows;
  const columns = (await client.query(`SELECT c.relname,a.attname,p.privilege
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    CROSS JOIN unnest($2::text[]) AS p(privilege)
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
      AND NOT has_table_privilege($1::oid,c.oid,p.privilege)
      AND has_column_privilege($1::oid,c.oid,a.attnum,p.privilege)`, [roleOid, COLUMN_PRIVILEGES])).rows;
  const extra = [], missing = [], triggers = [];
  const present = new Set(rows.filter(r => r.granted).map(r => `${r.relname}:${r.privilege}`));
  for (const r of rows) {
    const declared = r.relkind !== 'S' && expected.table.get(r.relname)?.has(r.privilege);
    if (r.granted && !declared) extra.push(`${r.relname}:${r.privilege}${r.relkind === 'S' ? '(secuencia)' : ''}`);
  }
  const relations = new Set(rows.map(r => r.relname));
  for (const [t, privileges] of expected.table) for (const p of privileges) if (!present.has(`${t}:${p}`)) missing.push(`${t}:${p}${relations.has(t) ? '' : '(sin tabla)'}`);
  const presentColumns = new Set(columns.map(r => `${r.relname}.${r.attname}:${r.privilege}`));
  for (const r of columns) if (!expected.columns.get(r.relname)?.get(r.privilege)?.has(r.attname)) extra.push(`${r.relname}.${r.attname}:${r.privilege}`);
  for (const [t, byPrivilege] of expected.columns) for (const [p, cols] of byPrivilege) for (const col of cols) {
    if (!presentColumns.has(`${t}.${col}:${p}`) && !present.has(`${t}:${p}`)) missing.push(`${t}.${col}:${p}`);
  }
  const enabled = async (table, trigger, fn) => (await client.query(`SELECT 1 FROM pg_trigger g JOIN pg_class c ON c.oid=g.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc f ON f.oid=g.tgfoid
    WHERE n.nspname='public' AND c.relname=$1 AND g.tgname=$2 AND g.tgenabled IN ('O','A') AND f.proname=$3`,
    [table, trigger, fn])).rowCount > 0;
  for (const t of expected.lockedUpdate) if (!(await enabled(t, 'deny_runtime_update', 'deny_runtime_mutation'))) triggers.push(`${t}:deny_runtime_update`);
  for (const [t, guards] of expected.guardedBy) for (const [name, fn] of guards) if (!(await enabled(t, name, fn))) triggers.push(`${t}:${name}`);
  return {extra: extra.sort(), missing: missing.sort(), triggers: triggers.sort()};
}
