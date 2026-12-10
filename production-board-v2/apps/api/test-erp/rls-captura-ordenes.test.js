import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, config} from './helpers.js';
import {poolRuntime, dbConLaboratorio} from '../src/conexiones.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

// RLS etapa 2, tanda 2 (DV-1130-04 y DV-1201-05, migración 245): Captura y órdenes. El rol runtime solo ve y escribe las filas de
// `innovatech.laboratory_id`; sin la variable o con otro laboratorio ve cero filas. El propietario (superusuario) se salta RLS.
// Requisito (a) de la etapa 2: `inventory_demand_original_valid` (la única `*_valid` invoker que lee una tabla de la tanda) falla
// cerrado sin variable de sesión.
const TABLAS = `c.relnamespace='public'::regnamespace AND c.relkind='r' AND (c.relname LIKE 'order%' OR c.relname LIKE 'capture%'
  OR c.relname IN ('works','business_events','event_resolutions')) AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid
  AND a.attname='laboratory_id' AND NOT a.attisdropped)`;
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

// Transacción del propietario que se deshace: concede UPDATE y DELETE al rol runtime (no los tiene en estas tablas), inserta
// la fila de prueba sin disparadores ni claves foráneas (session_replication_role=replica) y ejecuta `fn` como `innovatech_api`.
async function comoRuntime(fixture, fn) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('GRANT UPDATE, DELETE ON public.orders, public.capture_clinical_reasons TO innovatech_api');
    await c.query("SET LOCAL session_replication_role='replica'");
    await fixture(c);
    await c.query("SET LOCAL session_replication_role='origin'");
    await c.query('SET LOCAL ROLE innovatech_api');
    return await fn(c, lab => c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]));
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
}

test('orders: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const total = (await owner.query('SELECT count(*)::int AS n FROM orders')).rows[0].n;
  assert.ok(total >= 1, 'el propietario ve las órdenes sembradas (se salta RLS)');
  assert.equal((await sin.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, 0);
  assert.equal((await otro.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, 0);
  assert.equal((await propio.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, total);
  const usuario = (await owner.query('SELECT id FROM users WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [config.labId])).rows[0].id;
  const insertar = pool => pool.query('INSERT INTO orders(laboratory_id,id,captured_by) VALUES($1,$2,$3)', [config.labId, randomUUID(), usuario]);
  await assert.rejects(insertar(sin), {code: '42501'});
  await assert.rejects(insertar(otro), {code: '42501'});
  await comoRuntime(async () => {}, async (c, variable) => {
    const orden = (await owner.query('SELECT id FROM orders WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [config.labId])).rows[0].id;
    for (const lab of [null, randomUUID()]) {
      if (lab) await variable(lab); else await c.query("SELECT set_config('innovatech.laboratory_id','',true)");
      assert.equal((await c.query('UPDATE orders SET submitted_at=now() WHERE laboratory_id=$1 AND id=$2', [config.labId, orden])).rowCount, 0);
      assert.equal((await c.query('DELETE FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, orden])).rowCount, 0);
    }
    // Con la variable del laboratorio sí ve la fila: la política no vacía la tabla para quien corresponde.
    await variable(config.labId);
    assert.equal((await c.query('SELECT 1 FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, orden])).rowCount, 1);
  });
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, total);
});

test('capture_clinical_reasons: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const fila = {orden: randomUUID(), obra: randomUUID(), llave: randomUUID(), usuario: randomUUID()};
  const valores = [config.labId, fila.orden, 1, fila.obra, 1, 1, fila.llave, 11, 'V-107', 'Prueba RLS', fila.usuario, 'Prueba'];
  const insertar = `INSERT INTO capture_clinical_reasons(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,
    tooth,warning_code,reason,registered_by,registered_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`;
  await assert.rejects(sin.query(insertar, valores), {code: '42501'});
  await assert.rejects(otro.query(insertar, valores), {code: '42501'});
  await comoRuntime(c => c.query(insertar, valores), async (c, variable) => {
    const consulta = 'SELECT count(*)::int AS n FROM capture_clinical_reasons WHERE order_id=$1';
    await c.query("SELECT set_config('innovatech.laboratory_id','',true)");
    assert.equal((await c.query(consulta, [fila.orden])).rows[0].n, 0);
    await variable(randomUUID());
    assert.equal((await c.query(consulta, [fila.orden])).rows[0].n, 0);
    assert.equal((await c.query("UPDATE capture_clinical_reasons SET reason='x' WHERE order_id=$1", [fila.orden])).rowCount, 0);
    assert.equal((await c.query('DELETE FROM capture_clinical_reasons WHERE order_id=$1', [fila.orden])).rowCount, 0);
    await variable(config.labId);
    assert.equal((await c.query(consulta, [fila.orden])).rows[0].n, 1);
    // Con la variable propia pero una fila de otro laboratorio, WITH CHECK impide mover o escribir fuera del propio.
    await assert.rejects(c.query(insertar, [randomUUID(), ...valores.slice(1)]), {code: '42501'});
  });
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM capture_clinical_reasons WHERE order_id=$1', [fila.orden])).rows[0].n, 0);
});

test('todas las tablas de la tanda tienen RLS (sin FORCE) y una sola política del rol runtime; laboratory_context sigue fuera', async () => {
  const filas = (await owner.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
      (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS politicas,
      (SELECT pg_get_expr(p.polqual,p.polrelid)||'|'||pg_get_expr(p.polwithcheck,p.polrelid) FROM pg_policy p WHERE p.polrelid=c.oid LIMIT 1) AS expr,
      (SELECT string_agg(DISTINCT r.rolname,',') FROM pg_policy p CROSS JOIN LATERAL unnest(p.polroles) o(oid) JOIN pg_roles r ON r.oid=o.oid
        WHERE p.polrelid=c.oid) AS roles
    FROM pg_class c WHERE ${TABLAS} ORDER BY 1`)).rows;
  assert.equal(filas.length, 78, `${filas.length} tablas`);
  for (const f of filas) {
    assert.equal(f.relrowsecurity, true, f.relname);
    assert.equal(f.relforcerowsecurity, false, f.relname);
    assert.equal(f.politicas, 1, f.relname);
    assert.equal(f.expr, '(laboratory_id = laboratorio_sesion())|(laboratory_id = laboratorio_sesion())', f.relname);
    assert.equal(f.roles, 'innovatech_api', f.relname);
  }
  for (const necesaria of ['orders', 'order_admin', 'works', 'business_events', 'event_resolutions', 'capture_preparations']) {
    assert.ok(filas.some(f => f.relname === necesaria), necesaria);
  }
  assert.equal((await owner.query("SELECT relrowsecurity FROM pg_class WHERE oid='public.laboratory_context'::regclass")).rows[0].relrowsecurity, false);
  assert.equal((await sin.query('SELECT count(*)::int AS n FROM laboratory_context')).rows[0].n, 1);
  // `capture_system_reasons` es un catálogo global sin laboratory_id: no entra.
  assert.equal((await owner.query("SELECT relrowsecurity FROM pg_class WHERE oid='public.capture_system_reasons'::regclass")).rows[0].relrowsecurity, false);
});

test('requisito (a): sin variable de sesión o con otro laboratorio los *_valid que leen la tanda fallan cerrado', async () => {
  const lab = config.labId;
  const valida = pool => pool.query(`SELECT public.health_production_valid($1) AS produccion,public.health_custody_valid($1) AS custodia,
    public.health_material_valid($1) AS material,public.inventory_demand_original_valid($1) AS demanda,
    public.history_change_valid() AS historial,public.unit_change_valid() AS unidades`, [lab]).then(r => r.rows[0]);
  // `nucleo-piloto-r3` deja, en una base compartida, un encabezado de demanda inválido que hace falsa la validez del propietario.
  // Solo con ese encabezado detectado se admite el valor del propietario; con la base limpia la demanda debe ser válida.
  const referencia = await valida(owner);
  const encabezadoInvalido = (await owner.query('SELECT 1 FROM inventory_demand_original_headers WHERE laboratory_id=$1 AND NOT valid LIMIT 1', [lab])).rowCount > 0;
  if (!encabezadoInvalido) assert.equal(referencia.demanda, true, 'con la base limpia, la demanda original del propietario es válida');
  assert.deepEqual({...referencia, demanda: true}, {produccion: true, custodia: true, material: true, demanda: true, historial: true, unidades: true});
  assert.deepEqual(await valida(propio), referencia);
  // La única invoker que lee una tabla de la tanda (works) no da «válido» por ver cero filas.
  assert.equal((await sin.query('SELECT public.inventory_demand_original_valid($1) AS v', [lab])).rows[0].v, false);
  assert.equal((await otro.query('SELECT public.inventory_demand_original_valid($1) AS v', [lab])).rows[0].v, false);
  assert.equal((await sin.query('SELECT count(*)::int AS n FROM works')).rows[0].n, 0, 'sin variable, works se ve vacía');
  // Las demás solo comparan la huella del catálogo con el certificado y no dependen de las filas de la tanda; las SECURITY DEFINER
  // ven las filas reales (su dueño se salta RLS), no cero.
  const sinVariable = await valida(sin);
  assert.equal(sinVariable.demanda, false);
  assert.equal(sinVariable.historial, true);
  assert.equal(sinVariable.unidades, true);
  // Quitar la política de una tabla vigilada o de works invalida el certificado correspondiente (falla cerrado).
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL lock_timeout='2s'");
    await c.query('DROP POLICY rls_laboratorio ON public.works');
    const sinPolitica = (await c.query(`SELECT public.health_material_valid($1) AS material,public.inventory_demand_original_valid($1) AS demanda,
      public.unit_change_valid() AS unidades`, [lab])).rows[0];
    await c.query('ROLLBACK');
    assert.deepEqual(sinPolitica, {material: false, demanda: false, unidades: false});
    await c.query('BEGIN');
    await c.query("SET LOCAL lock_timeout='2s'");
    await c.query('DROP POLICY rls_laboratorio ON public.order_admin');
    assert.equal((await c.query('SELECT public.history_change_valid() AS v')).rows[0].v, false);
    await c.query('ROLLBACK');
    assert.equal((await c.query('SELECT public.history_change_valid() AS v')).rows[0].v, true);
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});

test('las huellas de Salud incluyen RLS y siguen vigentes con la variable presente', async () => {
  const huellas = ['health_production_fingerprint', 'health_custody_fingerprint', 'health_material_fingerprint',
    'inventory_demand_original_fingerprint', 'history_change_fingerprint', 'unit_change_fingerprint'];
  const antes = {};
  for (const h of huellas) {
    antes[h] = (await owner.query(`SELECT public.${h}() AS h`)).rows[0].h;
    assert.match(antes[h], /^[0-9a-f]{32}$/, h);
  }
  // Apagar RLS de una tabla vigilada cambia solo las huellas que la vigilan (medido tabla por tabla al construir la 245):
  // works: Material, Demanda y Unidades; order_admin: Historial y Unidades; orders: Historial (265) y Unidades.
  const c = await owner.connect();
  try {
    for (const [tabla, afectadas] of [['works', ['health_material_fingerprint', 'inventory_demand_original_fingerprint', 'unit_change_fingerprint']],
      ['order_admin', ['history_change_fingerprint', 'unit_change_fingerprint']], ['orders', ['history_change_fingerprint', 'unit_change_fingerprint']]]) {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout='2s'");
      await c.query(`ALTER TABLE public.${tabla} DISABLE ROW LEVEL SECURITY`);
      for (const h of huellas) {
        const ahora = (await c.query(`SELECT public.${h}() AS h`)).rows[0].h;
        assert.equal(ahora !== antes[h], afectadas.includes(h), `${tabla}: ${h}`);
      }
      await c.query('ROLLBACK');
    }
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});
