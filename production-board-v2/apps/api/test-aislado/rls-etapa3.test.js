import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {cargarConfig, ownerDb} from '../src/config.js';
import {RLS_POLITICA_EXACTA_SQL} from '../src/dominio/salud-cache.js';

// RLS etapa 3 (DV-1201-05): el cierre. Comprueba en el clúster desechable, tras TODAS las migraciones y la semilla, las tres piezas
// de las que depende que RLS aísle de verdad: (1) el rol runtime no se salta RLS, (2) `laboratorio_sesion()` es la que escribió la 242 y
// falla cerrado, (3) toda política de una tabla con `laboratory_id` es exactamente `laboratory_id = laboratorio_sesion()` en USING y
// en WITH CHECK. Solo lee el catálogo; las alteraciones del caso «malo» van dentro de una transacción que se revierte (ROLLBACK).
const config = cargarConfig();
if (config.environment !== 'desarrollo' || config.db.port !== 55441 || config.db.database !== 'innovatech_erp_local') {
  throw new Error('Estas pruebas alteran el catálogo dentro de transacciones revertidas: solo con node dev/erp/pruebas-aisladas.mjs (clúster desechable).');
}
const owner = new pg.Pool({...ownerDb(config), max: 2});
const runtime = new pg.Pool({...config.db, max: 2});
after(async () => {await Promise.all([owner.end(), runtime.end()]);});

const TABLAS_LAB = `c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
  AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND NOT a.attisdropped)`;
// pg_get_expr omite `public.` según el search_path de la sesión: se quita para comparar. Una función de otro esquema conserva su prefijo.
const ESPERADA = '(laboratory_id = laboratorio_sesion())';
const sinPublic = e => (e ?? '').replaceAll('public.', '');

// Devuelve las desviaciones respecto del contrato de la política. Es el oráculo del caso bueno y del malo.
async function politicasDesviadas(q) {
  const tablas = (await q.query(`SELECT c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c WHERE ${TABLAS_LAB} ORDER BY 2`)).rows;
  const politicas = (await q.query(`SELECT p.polrelid, p.polname, p.polcmd, p.polpermissive,
      (SELECT array_agg(r.rolname::text ORDER BY r.rolname) FROM unnest(p.polroles) o(oid) JOIN pg_roles r ON r.oid=o.oid) AS roles,
      pg_get_expr(p.polqual,p.polrelid) AS using_, pg_get_expr(p.polwithcheck,p.polrelid) AS check_
    FROM pg_policy p WHERE p.polrelid IN (SELECT c.oid FROM pg_class c WHERE ${TABLAS_LAB})`)).rows;
  const desviadas = [];
  for (const t of tablas) {
    const ps = politicas.filter(p => p.polrelid === t.oid);
    if (!t.relrowsecurity) desviadas.push(`${t.relname}: sin RLS`);
    if (t.relforcerowsecurity) desviadas.push(`${t.relname}: FORCE ROW LEVEL SECURITY (no se usa: el dueño debe seguir pudiendo mantener la tabla)`);
    if (ps.length !== 1) desviadas.push(`${t.relname}: ${ps.length} políticas (debe ser exactamente una)`);
    for (const p of ps) {
      if (p.polname !== 'rls_laboratorio') desviadas.push(`${t.relname}: política ${p.polname}`);
      if (p.polcmd !== '*') desviadas.push(`${t.relname}: ${p.polname} no es FOR ALL`);
      if (!p.polpermissive) desviadas.push(`${t.relname}: ${p.polname} es restrictiva`);
      if (JSON.stringify(p.roles) !== '["innovatech_api"]') desviadas.push(`${t.relname}: ${p.polname} para ${JSON.stringify(p.roles)}`);
      if (sinPublic(p.using_) !== ESPERADA) desviadas.push(`${t.relname}: USING ${p.using_}`);
      if (sinPublic(p.check_) !== ESPERADA) desviadas.push(`${t.relname}: WITH CHECK ${p.check_}`);
    }
  }
  return {tablas: tablas.length, desviadas};
}

test('el rol runtime no se salta RLS: sin BYPASSRLS, sin superusuario, sin ser dueño de ninguna tabla ni miembro de un dueño', async () => {
  const r = (await owner.query(`SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolcanlogin FROM pg_roles WHERE rolname='innovatech_api'`)).rows[0];
  assert.deepEqual(r, {rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolcanlogin: true});
  // Lo que ve la propia conexión runtime, no solo el catálogo.
  assert.equal((await runtime.query('SELECT current_user AS u, current_setting(\'is_superuser\') AS su')).rows[0].u, 'innovatech_api');
  assert.equal((await runtime.query("SELECT current_setting('is_superuser') AS su")).rows[0].su, 'off');
  assert.equal((await runtime.query("SELECT rolbypassrls FROM pg_roles WHERE rolname=current_user")).rows[0].rolbypassrls, false);
  // Dueño de ninguna tabla del esquema (un dueño se salta RLS salvo FORCE).
  assert.deepEqual((await owner.query(`SELECT c.relname FROM pg_class c JOIN pg_roles o ON o.oid=c.relowner
    WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') AND o.rolname='innovatech_api'`)).rows, []);
  // Ni miembro (directo o heredado) de quien sea dueño de una tabla o sea superusuario: la propiedad se comprueba con membresía.
  assert.deepEqual((await owner.query(`SELECT DISTINCT o.rolname FROM pg_class c JOIN pg_roles o ON o.oid=c.relowner
    WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') AND pg_has_role('innovatech_api',o.oid,'MEMBER')`)).rows, []);
  assert.deepEqual((await owner.query(`SELECT rolname FROM pg_roles WHERE rolsuper AND pg_has_role('innovatech_api',oid,'MEMBER')`)).rows, []);
  assert.deepEqual((await owner.query(`SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='innovatech_api'`)).rows, []);
  // Y las tablas con laboratory_id existen y son del dueño de la instalación, no del runtime.
  assert.ok((await owner.query(`SELECT count(*)::int AS n FROM pg_class c WHERE ${TABLAS_LAB}`)).rows[0].n >= 295);
});

// La definición vigente (la de la 253: la misma regla que la expresión regular de la 242, sin expresión regular, porque se evalúa
// por fila en los Nested Loop), normalizada en blanco. Si alguien la cambia, esta prueba obliga a revisarla a propósito.
const CUERPO_ESPERADO = "SELECT CASE WHEN pg_catalog.length(pg_catalog.current_setting('innovatech.laboratory_id',true))=36 AND pg_catalog.substr(pg_catalog.current_setting('innovatech.laboratory_id',true),9,1)='-' AND pg_catalog.substr(pg_catalog.current_setting('innovatech.laboratory_id',true),14,1)='-' AND pg_catalog.substr(pg_catalog.current_setting('innovatech.laboratory_id',true),19,1)='-' AND pg_catalog.substr(pg_catalog.current_setting('innovatech.laboratory_id',true),24,1)='-' AND pg_catalog.pg_input_is_valid(pg_catalog.current_setting('innovatech.laboratory_id',true),'pg_catalog.uuid') THEN pg_catalog.current_setting('innovatech.laboratory_id',true)::uuid END";
const blanco = s => s.replace(/\s+/g, ' ').trim();

test('laboratorio_sesion(): definición esperada, única, sin search_path propio y no sustituible por otro esquema ni por pg_temp', async () => {
  const todas = (await owner.query(`SELECT n.nspname, p.provolatile, p.proparallel, p.prosecdef, p.proisstrict, p.proleakproof, p.proretset, p.prokind, l.lanname,
      pg_get_function_result(p.oid) AS resultado, pg_get_function_arguments(p.oid) AS argumentos, p.proconfig, o.rolname AS dueno, p.prosrc
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang JOIN pg_roles o ON o.oid=p.proowner
    WHERE p.proname='laboratorio_sesion'`)).rows;
  assert.equal(todas.length, 1, 'una sola función con ese nombre en toda la base');
  const f = todas[0];
  assert.equal(f.nspname, 'public');
  assert.equal(f.provolatile, 's', 'STABLE');
  assert.equal(f.proparallel, 's', 'PARALLEL SAFE');
  assert.equal(f.prosecdef, false, 'SECURITY INVOKER: no corre con los privilegios del dueño');
  assert.equal(f.proisstrict, false);
  assert.equal(f.proretset, false);
  assert.equal(f.prokind, 'f');
  assert.equal(f.lanname, 'sql');
  assert.equal(f.resultado, 'uuid');
  assert.equal(f.argumentos, '');
  assert.equal(f.proconfig, null, 'sin SET search_path: se expande en línea dentro de la política; todo va calificado con pg_catalog');
  assert.equal(f.dueno, ownerDb(config).user);
  assert.equal(blanco(f.prosrc), CUERPO_ESPERADO);
  // EXECUTE: solo el rol runtime (y el dueño), nunca PUBLIC.
  assert.equal((await owner.query("SELECT has_function_privilege('innovatech_api','public.laboratorio_sesion()','EXECUTE') AS x")).rows[0].x, true);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid='public.laboratorio_sesion()'::regprocedure AND a.grantee=0`)).rows[0].n, 0, 'PUBLIC no tiene EXECUTE');
  // Toda política de la base la usa por su OID (la función de public), no por un nombre que otro esquema pueda ocultar.
  const dependientes = (await owner.query(`SELECT count(DISTINCT d.objid)::int AS n FROM pg_depend d JOIN pg_policy p ON p.oid=d.objid
    WHERE d.classid='pg_policy'::regclass AND d.refobjid='public.laboratorio_sesion()'::regprocedure`)).rows[0].n;
  const politicas = (await owner.query('SELECT count(*)::int AS n FROM pg_policy')).rows[0].n;
  assert.equal(dependientes, politicas, 'todas las políticas dependen de public.laboratorio_sesion()');
});

test('laboratorio_sesion() falla cerrado: sin variable NULL, con UUID el UUID, con basura NULL o error; nunca «todos»', async () => {
  const c = await runtime.connect();
  try {
    const lab = (await owner.query('SELECT id::text FROM laboratory_context LIMIT 1')).rows[0].id;
    assert.equal((await c.query('SELECT public.laboratorio_sesion() AS v')).rows[0].v, null, 'sin variable');
    await c.query("SELECT set_config('innovatech.laboratory_id',$1,false)", [lab]);
    assert.equal((await c.query('SELECT public.laboratorio_sesion()::text AS v')).rows[0].v, lab, 'con la variable');
    assert.equal((await c.query('SELECT public.laboratorio_sesion()::text AS v')).rows[0].v, lab, 'dos veces seguidas (STABLE)');
    for (const basura of ['', ' ', 'todos', '*', 'no-es-uuid', `${lab}x`, `${lab} `, `${lab}\n`, `${lab}' OR '1'='1`, 'null', '00000000-0000-0000-0000-00000000000g', `{${lab}}`]) {
      await c.query("SELECT set_config('innovatech.laboratory_id',$1,false)", [basura]);
      let valor, error = null;
      try {valor = (await c.query('SELECT public.laboratorio_sesion()::text AS v')).rows[0].v;} catch (e) {error = e;}
      // Cerrado: o devuelve NULL o falla; jamás un UUID.
      assert.ok(error !== null || valor === null, `valor ${JSON.stringify(basura)} devolvió ${valor}`);
      // Y con cualquier basura la política no deja pasar ninguna fila.
      assert.equal((await c.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 0, `valor ${JSON.stringify(basura)} dejó ver filas`);
    }
    // Quitar la variable de la sesión vuelve a NULL.
    await c.query('RESET innovatech.laboratory_id');
    assert.equal((await c.query('SELECT public.laboratorio_sesion() AS v')).rows[0].v, null);
    assert.equal((await c.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 0);
    // Con la variable válida sí se ven las del laboratorio.
    await c.query("SELECT set_config('innovatech.laboratory_id',$1,false)", [lab]);
    assert.ok((await c.query('SELECT count(*)::int AS n FROM users')).rows[0].n > 0);
  } finally {c.release();}
});

test('laboratorio_sesion() acepta exactamente lo mismo que la expresión regular de la 242 (253 sin expresión regular)', async () => {
  const c = await runtime.connect();
  try {
    const u = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
    const casos = [u, u.toUpperCase(), 'A0EEBC99-9c0b-4EF8-bb6d-6BB9BD380A11', '00000000-0000-0000-0000-000000000000',
      'a0eebc999-c0b-4ef8-bb6d-6bb9bd380a11', 'a0eebc99-9c0b4-ef8-bb6d-6bb9bd380a11', 'a0eebc99-9c0b-4ef8b-b6d-6bb9bd380a11',
      'a0eebc99-9c0b-4ef8-bb6d6-bb9bd380a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a1-', 'g0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      'a0eebc99-9c0g-4ef8-bb6d-6bb9bd380a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a1g', 'a0eebc99 9c0b 4ef8 bb6d 6bb9bd380a11',
      ' 0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a1 ', '{a0eebc999c0b4ef8-bb6d-6bb9bd380a11}',
      `{${u}}`, u.replaceAll('-', ''), 'a0ee-bc99-9c0b-4ef8-bb6d-6bb9-bd38-0a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11a',
      'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a1', '------------------------------------', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380ä11',
      'Ａ0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', '٠0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380aı1', 'a0eebc99-9c0b-4ef8-Kb6d-6bb9bd380a11',
      'a0eebc99\t9c0b-4ef8-bb6d-6bb9bd380a11'];
    for (const x of casos) {
      await c.query("SELECT set_config('innovatech.laboratory_id',$1,false)", [x]);
      const {v, e} = (await c.query(`SELECT public.laboratorio_sesion()::text AS v,
        CASE WHEN $1::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN $1::text::uuid::text END AS e`, [x])).rows[0];
      assert.equal(v, e, `valor ${JSON.stringify(x)}`);
    }
  } finally {c.release();}
});

test('un objeto de otro esquema o de pg_temp con el nombre laboratorio_sesion no sustituye a la función de las políticas', async () => {
  const lab = (await owner.query('SELECT id::text FROM laboratory_context LIMIT 1')).rows[0].id;
  const c = await runtime.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", ['sin-uuid']);
    // Sombra en pg_temp (el runtime puede crear temporales) y search_path hostil: la política resolvió la función por OID al crearse.
    let sombra = true;
    await c.query('SAVEPOINT sombra');
    try {
      await c.query("CREATE FUNCTION pg_temp.laboratorio_sesion() RETURNS uuid LANGUAGE sql AS $$ SELECT laboratory_id FROM public.users LIMIT 1 $$");
    } catch (e) {sombra = false; assert.equal(e.code, '42501', `la sombra solo puede fallar por permisos: ${e.message}`); await c.query('ROLLBACK TO sombra');}
    await c.query('SET LOCAL search_path = pg_temp, pg_catalog');
    assert.equal((await c.query('SELECT count(*)::int AS n FROM public.users')).rows[0].n, 0, `con búsqueda hostil (sombra creada: ${sombra}) no se ven filas`);
    await c.query('ROLLBACK');
  } finally {c.release();}
  // Un esquema ajeno con la misma función, creado por el dueño: tampoco cambia lo que ven las políticas.
  const o = await owner.connect();
  try {
    await o.query('BEGIN');
    await o.query("SET LOCAL lock_timeout='2s'");
    await o.query('CREATE SCHEMA sombra_rls');
    await o.query("CREATE FUNCTION sombra_rls.laboratorio_sesion() RETURNS uuid LANGUAGE sql AS $$ SELECT laboratory_id FROM public.users LIMIT 1 $$");
    await o.query('GRANT USAGE ON SCHEMA sombra_rls TO innovatech_api');
    await o.query('GRANT EXECUTE ON FUNCTION sombra_rls.laboratorio_sesion() TO innovatech_api');
    // En la misma transacción, como el rol runtime sin variable y con la sombra primera en el search_path.
    await o.query('SET LOCAL ROLE innovatech_api');
    await o.query('SET LOCAL search_path = sombra_rls, public');
    assert.equal((await o.query('SELECT count(*)::int AS n FROM public.users')).rows[0].n, 0, 'la sombra de otro esquema no abre las filas');
    assert.equal((await o.query('SELECT count(*)::int AS n FROM public.users WHERE laboratory_id=$1', [lab])).rows[0].n, 0);
  } finally {await o.query('ROLLBACK'); o.release();}
});

test('toda política de una tabla con laboratory_id es exactamente laboratory_id = laboratorio_sesion() en USING y en WITH CHECK', async () => {
  const {tablas, desviadas} = await politicasDesviadas(owner);
  assert.ok(tablas >= 295, `tablas con laboratory_id: ${tablas}`);
  assert.deepEqual(desviadas, []);
  // La única tabla sin laboratory_id con política o RLS es una decisión explícita: ninguna.
  assert.deepEqual((await owner.query(`SELECT c.relname FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
    AND NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND NOT a.attisdropped)
    AND (c.relrowsecurity OR EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid)) ORDER BY 1`)).rows, []);
});

test('el oráculo de políticas falla con el caso malo (transacción revertida): USING (true), WITH CHECK distinto, política extra, otro rol, sin RLS', async () => {
  const casos = [
    ['USING (true)', t => `DROP POLICY rls_laboratorio ON public.${t}; CREATE POLICY rls_laboratorio ON public.${t} AS PERMISSIVE FOR ALL TO innovatech_api USING (true) WITH CHECK (laboratory_id = public.laboratorio_sesion())`, /USING true/],
    ['WITH CHECK (true)', t => `DROP POLICY rls_laboratorio ON public.${t}; CREATE POLICY rls_laboratorio ON public.${t} AS PERMISSIVE FOR ALL TO innovatech_api USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (true)`, /WITH CHECK true/],
    ['otra expresión', t => `DROP POLICY rls_laboratorio ON public.${t}; CREATE POLICY rls_laboratorio ON public.${t} AS PERMISSIVE FOR ALL TO innovatech_api USING (laboratory_id IS NOT NULL) WITH CHECK (laboratory_id = public.laboratorio_sesion())`, /USING \(laboratory_id IS NOT NULL\)/],
    ['política extra', t => `CREATE POLICY extra ON public.${t} AS PERMISSIVE FOR SELECT TO innovatech_api USING (true)`, /2 políticas/],
    ['otro rol', t => `DROP POLICY rls_laboratorio ON public.${t}; CREATE POLICY rls_laboratorio ON public.${t} AS PERMISSIVE FOR ALL TO PUBLIC USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion())`, /para/],
    ['sin RLS', t => `ALTER TABLE public.${t} DISABLE ROW LEVEL SECURITY`, /sin RLS/],
    ['FORCE', t => `ALTER TABLE public.${t} FORCE ROW LEVEL SECURITY`, /FORCE/],
  ];
  for (const [nombre, sql, esperado] of casos) {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout='2s'");
      for (const s of sql('sites').split('; ')) await c.query(s);
      const {desviadas} = await politicasDesviadas(c);
      assert.ok(desviadas.length > 0, `${nombre}: el oráculo no vio el caso malo`);
      assert.match(desviadas.join('\n'), esperado, nombre);
    } finally {await c.query('ROLLBACK'); c.release();}
  }
  // Tras los ROLLBACK la base sigue como estaba.
  assert.deepEqual((await politicasDesviadas(owner)).desviadas, []);
});

// El mismo criterio que usa la cobertura de Salud (`rls_ok` de salud-cache.js, que lee el árbol almacenado de la política porque
// pg_get_expr bloquea la tabla): debe aceptar las 295 tablas y rechazar cada caso malo. Si otra versión de PostgreSQL cambiara el
// formato del árbol, esta prueba falla en vez de dejar a Salud sin caché sin que nadie lo note.
const COBERTURA = `SELECT t.relname, ${RLS_POLITICA_EXACTA_SQL} AS ok FROM pg_class t WHERE ${TABLAS_LAB.replaceAll('c.', 't.')} AND t.relrowsecurity ORDER BY 1`;
const POL = (usando, comprobar, para = 'TO innovatech_api', cmd = 'ALL') => `DROP POLICY rls_laboratorio ON public.sites; CREATE POLICY rls_laboratorio ON public.sites AS PERMISSIVE FOR ${cmd} ${para} USING (${usando}) ${comprobar === null ? '' : `WITH CHECK (${comprobar})`}`;
const EXACTA = 'laboratory_id = public.laboratorio_sesion()';

test('rls_ok de salud-cache.js acepta las tablas con la política exacta y rechaza USING (true), WITH CHECK distinto, política extra y otro rol', async () => {
  const buenas = (await owner.query(COBERTURA)).rows;
  assert.ok(buenas.length >= 295);
  assert.deepEqual(buenas.filter(r => r.ok !== true).map(r => r.relname), []);
  const casos = [
    ['USING (true)', POL('true', EXACTA)],
    ['WITH CHECK (true)', POL(EXACTA, 'true')],
    ['expresión invertida', POL('public.laboratorio_sesion() = laboratory_id', EXACTA)],
    ['con una condición añadida', POL(`${EXACTA} OR true`, EXACTA)],
    ['otra columna', POL('id::text = public.laboratorio_sesion()::text', EXACTA)],
    ['política extra', 'CREATE POLICY extra ON public.sites AS PERMISSIVE FOR SELECT TO innovatech_api USING (true)'],
    ['otro rol', POL(EXACTA, EXACTA, 'TO PUBLIC')],
    ['solo SELECT', POL(EXACTA, null, 'TO innovatech_api', 'SELECT')],
    ['sin política', 'DROP POLICY rls_laboratorio ON public.sites'],
  ];
  for (const [nombre, sql] of casos) {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout='2s'");
      for (const s of sql.split('; ')) await c.query(s);
      const r = (await c.query(COBERTURA)).rows.filter(x => x.ok !== true).map(x => x.relname);
      assert.deepEqual(r, ['sites'], nombre);
    } finally {await c.query('ROLLBACK'); c.release();}
  }
});

// Vistas: una vista corre con los privilegios de su dueño (superusuario, se salta RLS) salvo que sea `security_invoker`. TODA vista de
// `public` debe serlo, lea lo que lea (una vista sobre otra vista, o sobre una función, también se salta RLS si no lo es). La única salida
// es esta lista de excepciones justificadas (nombre → motivo); hoy vacía: las cuatro vistas de `public` son de Inventario y ya son invoker.
const VISTAS_EXCEPCION = {};
const LEEN_TABLAS_LAB = `SELECT DISTINCT v.oid, v.relname, v.relkind, v.reloptions FROM pg_class v
  JOIN pg_rewrite r ON r.ev_class=v.oid JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=r.oid AND d.refclassid='pg_class'::regclass
  JOIN pg_class c ON c.oid=d.refobjid AND c.oid<>v.oid
  WHERE v.relnamespace='public'::regnamespace AND v.relkind IN ('v','m') AND ${TABLAS_LAB}`;
const TODAS_LAS_VISTAS = `SELECT v.relname, v.reloptions FROM pg_class v WHERE v.relnamespace='public'::regnamespace AND v.relkind='v' ORDER BY 1`;
const esInvoker = v => (v.reloptions ?? []).some(o => /^security_invoker=(true|on|1)$/i.test(o));
const sinInvoker = async q => (await q.query(TODAS_LAS_VISTAS)).rows.filter(v => !esInvoker(v) && !Object.hasOwn(VISTAS_EXCEPCION, v.relname)).map(v => v.relname);

test('toda vista de public es security_invoker, lea lo que lea (o está en la lista de excepciones justificadas)', async () => {
  const todas = (await owner.query(TODAS_LAS_VISTAS)).rows;
  assert.ok(todas.length >= 4, 'el oráculo ve las vistas de Inventario (si no ve ninguna, dejó de funcionar)');
  assert.deepEqual(await sinInvoker(owner), [], 'una vista sin security_invoker se salta RLS: pásela a security_invoker o justifíquela en VISTAS_EXCEPCION');
  // Las que leen tablas con laboratory_id siguen siendo las de Inventario.
  assert.ok((await owner.query(`${LEEN_TABLAS_LAB} AND v.relkind='v'`)).rows.length >= 4);
  for (const [nombre, motivo] of Object.entries(VISTAS_EXCEPCION)) {
    assert.ok(motivo.length >= 10, `${nombre}: falta el motivo`);
    assert.ok(todas.some(v => v.relname === nombre), `excepción obsoleta: ${nombre}`);
  }
  // Casos malos (transacción revertida): una vista normal sobre una tabla con laboratory_id, y una normal construida sobre una invoker.
  for (const [nombre, sql, esperado] of [
    ['sobre una tabla', ['CREATE VIEW public.vista_mala_rls AS SELECT id, laboratory_id FROM public.sites'], ['vista_mala_rls']],
    ['sobre otra vista', ['CREATE VIEW public.v1_rls WITH (security_invoker=true) AS SELECT id, laboratory_id FROM public.sites',
      'CREATE VIEW public.v2_rls AS SELECT id FROM public.v1_rls'], ['v2_rls']],
    ['sin leer ninguna tabla', ['CREATE VIEW public.v3_rls AS SELECT 1 AS uno'], ['v3_rls']],
  ]) {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      for (const q of sql) await c.query(q);
      assert.deepEqual(await sinInvoker(c), esperado, nombre);
    } finally {await c.query('ROLLBACK'); c.release();}
  }
});

test('no hay vistas materializadas con laboratory_id ni que lean tablas con laboratory_id (no pasan por RLS)', async () => {
  const conColumna = (await owner.query(`SELECT c.relname FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='m'
    AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND NOT a.attisdropped) ORDER BY 1`)).rows.map(r => r.relname);
  assert.deepEqual(conColumna, []);
  assert.deepEqual((await owner.query(`${LEEN_TABLAS_LAB} AND v.relkind='m' ORDER BY 2`)).rows.map(r => r.relname), []);
  assert.deepEqual((await owner.query(`SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='m'`)).rows, []);
});
