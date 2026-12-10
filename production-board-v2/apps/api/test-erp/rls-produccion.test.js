import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, config} from './helpers.js';
import {poolRuntime, dbConLaboratorio} from '../src/conexiones.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

// RLS etapa 2, tanda 4 (DV-1130-04 y DV-1201-05, migración 247): Producción y calidad. El rol runtime solo ve y escribe las filas de
// `innovatech.laboratory_id`; sin la variable o con otro laboratorio ve cero filas. El propietario (superusuario) se salta RLS.
// Requisito (a): `health_production_canonical` y `unit_change_relevant` (invoker, leen la tanda y sirven a Salud) fallan cerrado
// (42501) sin la variable de sesión.
const TABLAS_TANDA = `production_board_versions production_header_change_units production_header_changes production_lines production_routes
  production_scans production_step_times production_time_sets production_unit_events production_units production_work_changes
  quality_checklist_versions quality_checklists quality_folio_counters quality_inspections reworks nonconformities stations station_devices
  route_nodes route_versions piecework_participation_versions piecework_participations piecework_quarantine payroll_adjustments
  payroll_cancellation_requests payroll_lines payroll_payments payroll_periods payroll_run_items payroll_runs payroll_settlements work_admin
  work_assignments work_commitment_changes work_line_connectors work_line_teeth work_lines work_route_adjustments work_versions`.split(/\s+/);
const TABLAS = `c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname = ANY('{${TABLAS_TANDA.join(',')}}')`;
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

// Transacción del propietario que se deshace: concede UPDATE y DELETE al rol runtime en las tablas de prueba, inserta la fila
// sin disparadores ni claves foráneas y ejecuta `fn` como `innovatech_api`.
async function comoRuntime(fixture, fn) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('GRANT UPDATE, DELETE ON public.stations, public.production_time_sets TO innovatech_api');
    await c.query("SET LOCAL session_replication_role='replica'");
    await fixture(c);
    await c.query("SET LOCAL session_replication_role='origin'");
    await c.query('SET LOCAL ROLE innovatech_api');
    return await fn(c, lab => c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]));
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
}

// Ciclo común: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra; con la propia sí se ve.
async function cicloTabla({tabla, insertar, valores, consulta, ids, actualizar, soloAjeno = false, borrable = true}) {
  await assert.rejects(sin.query(insertar, valores), {code: '42501', message: /row-level security/});
  await assert.rejects(otro.query(insertar, valores), {code: '42501', message: /row-level security/});
  await comoRuntime(c => c.query(insertar, valores), async (c, variable) => {
    await c.query("SELECT set_config('innovatech.laboratory_id','',true)");
    assert.equal((await c.query(consulta, ids)).rows[0].n, 0, `${tabla}: sin variable`);
    await variable(randomUUID());
    assert.equal((await c.query(consulta, ids)).rows[0].n, 0, `${tabla}: otro laboratorio`);
    assert.equal((await c.query(actualizar, ids)).rowCount, 0, `${tabla}: UPDATE ajeno`);
    assert.equal((await c.query(`DELETE FROM ${tabla} WHERE id=$1`, [ids[0]])).rowCount, 0, `${tabla}: DELETE ajeno`);
    await variable(config.labId);
    assert.equal((await c.query(consulta, ids)).rows[0].n, 1, `${tabla}: con la variable propia`);
    // WITH CHECK: con la variable propia no se escribe una fila de otro laboratorio.
    await c.query('SAVEPOINT ajeno');
    await assert.rejects(c.query(insertar, [randomUUID(), ...valores.slice(1)]), {code: '42501', message: /row-level security/});
    await c.query('ROLLBACK TO SAVEPOINT ajeno');
    // Los disparadores de la tabla pueden vetar la edición propia del runtime (no es lo que se prueba aquí): se omite si `soloAjeno`.
    if (!soloAjeno) {
      assert.equal((await c.query(actualizar, ids)).rowCount, 1, `${tabla}: UPDATE propio`);
      if (borrable) assert.equal((await c.query(`DELETE FROM ${tabla} WHERE id=$1`, [ids[0]])).rowCount, 1, `${tabla}: DELETE propio`);
    }
  });
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM ${tabla} WHERE id=$1`, [ids[0]])).rows[0].n, 0);
}

test('stations: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const id = randomUUID();
  const total = (await owner.query('SELECT count(*)::int AS n FROM stations')).rows[0].n;
  assert.ok(total >= 1, 'el propietario ve las estaciones sembradas (se salta RLS)');
  assert.equal((await sin.query('SELECT count(*)::int AS n FROM stations')).rows[0].n, 0);
  assert.equal((await otro.query('SELECT count(*)::int AS n FROM stations')).rows[0].n, 0);
  assert.equal((await propio.query('SELECT count(*)::int AS n FROM stations')).rows[0].n, total);
  await cicloTabla({tabla: 'stations', insertar: 'INSERT INTO stations(laboratory_id,id,code,label,ordinal) VALUES($1,$2,$3,$4,$5)',
    valores: [config.labId, id, 'rls' + id.slice(0, 8), 'Prueba RLS', 999], consulta: 'SELECT count(*)::int AS n FROM stations WHERE id=$1', ids: [id],
    actualizar: "UPDATE stations SET label=label||'x' WHERE id=$1", soloAjeno: true});
});

test('production_time_sets: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const id = randomUUID(), ruta = (await owner.query('SELECT id FROM production_routes WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [config.labId])).rows[0].id;
  await cicloTabla({tabla: 'production_time_sets', insertar: 'INSERT INTO production_time_sets(laboratory_id,id,route_id) VALUES($1,$2,$3)',
    valores: [config.labId, id, ruta], consulta: 'SELECT count(*)::int AS n FROM production_time_sets WHERE id=$1', ids: [id],
    actualizar: 'UPDATE production_time_sets SET revision=revision+1 WHERE id=$1', soloAjeno: true});
});

test('todas las tablas de la tanda tienen RLS (sin FORCE) y una sola política del rol runtime; laboratory_context sigue fuera', async () => {
  const filas = (await owner.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
      (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS politicas,
      (SELECT pg_get_expr(p.polqual,p.polrelid)||'|'||pg_get_expr(p.polwithcheck,p.polrelid) FROM pg_policy p WHERE p.polrelid=c.oid LIMIT 1) AS expr,
      (SELECT string_agg(DISTINCT r.rolname,',') FROM pg_policy p CROSS JOIN LATERAL unnest(p.polroles) o(oid) JOIN pg_roles r ON r.oid=o.oid
        WHERE p.polrelid=c.oid) AS roles
    FROM pg_class c WHERE ${TABLAS} ORDER BY 1`)).rows;
  assert.equal(filas.length, 40, `${filas.length} tablas`);
  assert.equal(TABLAS_TANDA.length, 40);
  for (const f of filas) {
    assert.equal(f.relrowsecurity, true, f.relname);
    assert.equal(f.relforcerowsecurity, false, f.relname);
    assert.equal(f.politicas, 1, f.relname);
    assert.equal(f.expr, '(laboratory_id = laboratorio_sesion())|(laboratory_id = laboratorio_sesion())', f.relname);
    assert.equal(f.roles, 'innovatech_api', f.relname);
  }
  // Ninguna tabla de estos prefijos con `laboratory_id` queda sin RLS (una tabla futura debe entrar en la lista de la migración).
  const sinRls = (await owner.query(`SELECT c.relname FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND NOT c.relrowsecurity
    AND c.relname ~ '^(production_|quality_|piecework_|payroll_|work_|route_|station)' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid
    AND a.attname='laboratory_id' AND NOT a.attisdropped) ORDER BY 1`)).rows.map(r => r.relname);
  assert.deepEqual(sinRls, [], 'tablas de Producción y calidad con laboratory_id sin RLS');
  assert.equal((await owner.query("SELECT relrowsecurity FROM pg_class WHERE oid='public.laboratory_context'::regclass")).rows[0].relrowsecurity, false);
  // Las bitácoras de Salud, Historial y Unidades (que esta tanda dejó para el final) entraron en la tanda 6 (249).
  for (const bitacora of ['unit_changes', 'history_changes', 'history_new_orders']) {
    assert.equal((await owner.query('SELECT relrowsecurity FROM pg_class WHERE oid=$1::regclass', ['public.' + bitacora])).rows[0].relrowsecurity, true, bitacora);
  }
  // Con RLS en la instalación al menos logística 16 + captura y órdenes 77 + inventario 55 + producción y calidad 40.
  assert.ok((await owner.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace='public'::regnamespace AND relrowsecurity")).rows[0].n >= 189);
  for (const t of ['production_units', 'production_unit_events', 'work_versions']) {
    assert.ok((await owner.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n >= 1, `la semilla tiene filas en ${t}`);
    assert.equal((await sin.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} sin variable`);
    assert.equal((await otro.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} otro laboratorio`);
    assert.equal((await propio.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, (await owner.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, t);
  }
  // La vista que lee production_units sigue en security_invoker (246).
  assert.ok((await owner.query("SELECT reloptions FROM pg_class WHERE oid='public.inventory_pending_demand'::regclass")).rows[0].reloptions?.includes('security_invoker=true'));
  assert.equal((await sin.query('SELECT count(*)::int AS n FROM inventory_pending_demand')).rows[0].n, 0);
});

test('requisito (a): sin variable de sesión o con otro laboratorio las funciones invoker que leen la tanda fallan cerrado', async () => {
  const lab = config.labId;
  const orden = filas => filas.map(f => [JSON.stringify(f), f]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, f]) => f);
  const unidad = (await owner.query('SELECT id,order_id,work_id FROM production_units WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [lab])).rows[0];
  const llamadas = [
    ['health_production_canonical', 'SELECT * FROM health_production_canonical($1,NULL)', [lab]],
    ['health_production_canonical(unidad)', 'SELECT * FROM health_production_canonical($1,ARRAY[$2]::uuid[])', [lab, unidad.id]],
    ['unit_change_relevant(order)', "SELECT unit_change_relevant($1,'order',$2) AS r", [lab, unidad.order_id]],
    ['unit_change_relevant(work)', "SELECT unit_change_relevant($1,'work',$2) AS r", [lab, unidad.work_id]],
    ['unit_change_relevant(global)', "SELECT unit_change_relevant($1,'global',$2) AS r", [lab, unidad.id]],
  ];
  for (const [nombre, sql, args] of llamadas) {
    await assert.rejects(sin.query(sql, args), {code: '42501'}, `${nombre} sin variable`);
    await assert.rejects(otro.query(sql, args), {code: '42501'}, `${nombre} otro laboratorio`);
    // Con la variable propia da lo mismo que el propietario (que no depende de RLS).
    assert.deepEqual(orden((await propio.query(sql, args)).rows), orden((await owner.query(sql, args)).rows), `${nombre}: el runtime con su variable difiere del propietario`);
  }
  assert.equal((await owner.query("SELECT unit_change_relevant($1,'order',$2) AS r", [lab, unidad.order_id])).rows[0].r, true);
  assert.equal((await owner.query("SELECT unit_change_relevant($1,'order',$2) AS r", [lab, randomUUID()])).rows[0].r, false);
  assert.ok((await owner.query('SELECT count(*)::int AS n FROM health_production_canonical($1,NULL)', [lab])).rows[0].n >= 1, 'la semilla tiene salidas de producción');
  // Las `*_valid` solo comparan huellas con su certificado: el propietario y el runtime con su variable coinciden y están vigentes.
  const valida = pool => pool.query(`SELECT public.health_production_valid($1) AS produccion,public.health_custody_valid($1) AS custodia,
    public.health_material_valid($1) AS material,public.inventory_demand_original_valid($1) AS demanda,
    public.history_change_valid() AS historial,public.unit_change_valid() AS unidades`, [lab]).then(r => r.rows[0]);
  const referencia = await valida(owner);
  const encabezadoInvalido = (await owner.query('SELECT 1 FROM inventory_demand_original_headers WHERE laboratory_id=$1 AND NOT valid LIMIT 1', [lab])).rowCount > 0;
  if (!encabezadoInvalido) assert.equal(referencia.demanda, true, 'con la base limpia, la demanda original del propietario es válida');
  assert.deepEqual({...referencia, demanda: true}, {produccion: true, custodia: true, material: true, demanda: true, historial: true, unidades: true});
  assert.deepEqual(await valida(propio), referencia);
  // Quitar la política de una tabla vigilada invalida el certificado correspondiente (falla cerrado).
  const c = await owner.connect();
  try {
    for (const [tabla, esperado] of [['production_unit_events', {produccion: false, historial: false, unidades: false}],
      ['piecework_participations', {produccion: false}], ['production_units', {historial: false, unidades: false}]]) {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout='2s'");
      await c.query(`DROP POLICY rls_laboratorio ON public.${tabla}`);
      const r = (await c.query(`SELECT public.health_production_valid($1) AS produccion,public.history_change_valid() AS historial,
        public.unit_change_valid() AS unidades`, [lab])).rows[0];
      await c.query('ROLLBACK');
      for (const [k, v] of Object.entries(esperado)) assert.equal(r[k], v, `${tabla}: ${k}`);
    }
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});

test('SET row_security = off con la variable vacía no abre health_production_canonical: falla cerrado', async () => {
  const c = await sin.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('innovatech.laboratory_id','',true)");
    await c.query('SET LOCAL row_security = off');
    await assert.rejects(c.query('SELECT * FROM health_production_canonical($1,NULL)', [config.labId]), {code: /^(42501|0LP01)$/});
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});

test('las huellas de Salud incluyen RLS: apagar RLS en una tabla vigilada cambia solo las huellas que la vigilan', async () => {
  const huellas = {production: 'health_production_fingerprint', custody: 'health_custody_fingerprint', material: 'health_material_fingerprint',
    demand: 'inventory_demand_original_fingerprint', history: 'history_change_fingerprint', unit: 'unit_change_fingerprint'};
  // Medido tabla por tabla al construir la 247. Las demás tablas de la tanda no están vigiladas y no mueven ninguna huella.
  const medido = {
    production_unit_events: ['production', 'history', 'unit'], production_units: ['history', 'unit'], piecework_participations: ['production'],
    nonconformities: ['history', 'unit'], reworks: ['history', 'unit'], stations: ['history', 'unit'], production_lines: ['unit'],
    production_routes: ['unit'], quality_inspections: ['unit'], route_nodes: ['unit'], work_versions: ['unit'],
    // 265: work_admin es fuente de Historial.
    work_admin: ['history']};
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
});
