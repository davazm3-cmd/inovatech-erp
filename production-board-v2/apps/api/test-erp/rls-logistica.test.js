import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, config} from './helpers.js';
import {poolRuntime, dbConLaboratorio} from '../src/conexiones.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

// RLS etapa 2, tanda 1 (DV-1130-04 y DV-1201-05, migración 243): Logística. El rol runtime solo ve y escribe las filas de
// `innovatech.laboratory_id`; sin la variable o con otro laboratorio ve cero filas. El propietario (superusuario) se salta RLS.
const CONSULTA = 'SELECT count(*)::int AS n FROM logistics_shipments';
let sin, otro, propio, envio, cliente, usuario;

before(async () => {
  await exigirBaseDePrueba(owner, config.db.database);
  sin = new pg.Pool({...config.db, max: 1});                                               // rol runtime sin variable de sesión
  otro = new pg.Pool({...dbConLaboratorio(config.db, randomUUID()), max: 1});            // otro laboratorio
  propio = poolRuntime(config, {max: 1});                                                  // el de esta instalación
  cliente = (await owner.query('SELECT id FROM customers WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [config.labId])).rows[0].id;
  usuario = (await owner.query('SELECT id FROM users WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [config.labId])).rows[0].id;
  envio = randomUUID();
  await owner.query(`INSERT INTO logistics_shipments(laboratory_id,id,customer_id,destination_name,created_by)
    VALUES($1,$2,$3,'Prueba RLS',$4)`, [config.labId, envio, cliente, usuario]);
});
after(async () => {
  await owner?.query('DELETE FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2', [config.labId, envio]).catch(() => {});
  await Promise.all([sin?.end(), otro?.end(), propio?.end()]);
  await owner.end();
});

test('sin variable de sesión el rol runtime ve cero filas de logistics_shipments y no inserta', async () => {
  assert.equal((await owner.query(CONSULTA)).rows[0].n >= 1, true, 'el propietario ve la fila (se salta RLS)');
  assert.equal((await sin.query(CONSULTA)).rows[0].n, 0);
  await assert.rejects(sin.query(`INSERT INTO logistics_shipments(laboratory_id,id,customer_id,destination_name,created_by)
    VALUES($1,$2,$3,'Sin variable',$4)`, [config.labId, randomUUID(), cliente, usuario]), {code: '42501'});
});

test('con el UUID de otro laboratorio ve cero filas, no inserta ni actualiza las ajenas', async () => {
  assert.equal((await otro.query(CONSULTA)).rows[0].n, 0);
  await assert.rejects(otro.query(`INSERT INTO logistics_shipments(laboratory_id,id,customer_id,destination_name,created_by)
    VALUES($1,$2,$3,'Otro laboratorio',$4)`, [config.labId, randomUUID(), cliente, usuario]), {code: '42501'});
  // El rol runtime solo tiene UPDATE por columnas (carrier_code entre ellas): las filas ajenas no se ven, no se actualizan.
  assert.equal((await otro.query("UPDATE logistics_shipments SET carrier_code='x' WHERE laboratory_id=$1 AND id=$2", [config.labId, envio])).rowCount, 0);
  assert.equal((await owner.query('SELECT 1 FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2', [config.labId, envio])).rowCount, 1);
});

test('con su propio laboratorio ve su fila e inserta, pero no una fila de otro laboratorio', async () => {
  assert.equal((await propio.query('SELECT 1 FROM logistics_shipments WHERE id=$1', [envio])).rowCount, 1);
  const id = randomUUID();
  try {
    assert.equal((await propio.query(`INSERT INTO logistics_shipments(laboratory_id,id,customer_id,destination_name,created_by)
      VALUES($1,$2,$3,'Propio',$4)`, [config.labId, id, cliente, usuario])).rowCount, 1);
    assert.equal((await propio.query('SELECT 1 FROM logistics_shipments WHERE id=$1', [id])).rowCount, 1);
    await assert.rejects(propio.query(`INSERT INTO logistics_shipments(laboratory_id,id,customer_id,destination_name,created_by)
      VALUES($1,$2,$3,'Ajeno',$4)`, [randomUUID(), randomUUID(), cliente, usuario]), {code: '42501'});
  } finally {await owner.query('DELETE FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2', [config.labId, id]);}
});

test('las 16 tablas de Logística tienen RLS y su política; laboratory_context sigue fuera; el rol runtime no se salta RLS', async () => {
  const filas = (await owner.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
      (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS politicas,
      (SELECT pg_get_expr(p.polqual,p.polrelid)||'|'||pg_get_expr(p.polwithcheck,p.polrelid) FROM pg_policy p WHERE p.polrelid=c.oid LIMIT 1) AS expr
    FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname LIKE 'logistics\\_%' ORDER BY 1`)).rows;
  assert.equal(filas.length, 16, filas.map(f => f.relname).join(','));
  for (const f of filas) {
    assert.equal(f.relrowsecurity, true, f.relname);
    assert.equal(f.politicas, 1, f.relname);
    assert.equal(f.expr, '(laboratory_id = laboratorio_sesion())|(laboratory_id = laboratorio_sesion())', f.relname);
  }
  assert.equal((await owner.query("SELECT relrowsecurity FROM pg_class WHERE oid='public.laboratory_context'::regclass")).rows[0].relrowsecurity, false);
  // El arranque de la API la lee sin variable de sesión.
  assert.equal((await sin.query('SELECT count(*)::int AS n FROM laboratory_context')).rows[0].n, 1);
  const rol = (await owner.query("SELECT rolbypassrls,rolsuper FROM pg_roles WHERE rolname=$1", [config.db.user])).rows[0];
  assert.deepEqual(rol, {rolbypassrls: false, rolsuper: false});
  const politicas = (await owner.query(`SELECT DISTINCT r.rolname FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
    CROSS JOIN LATERAL unnest(p.polroles) o(oid) JOIN pg_roles r ON r.oid=o.oid WHERE c.relname LIKE 'logistics\\_%'`)).rows.map(r => r.rolname);
  assert.deepEqual(politicas, ['innovatech_api']);
});

test('otra tabla (logistics_cells): otro UUID ve cero filas; UPDATE y DELETE ajenos afectan cero filas', async () => {
  const celda = randomUUID(), codigo = `RLS-${celda.slice(0, 8).toUpperCase()}`;
  await owner.query('INSERT INTO logistics_cells(laboratory_id,id,code) VALUES($1,$2,$3)', [config.labId, celda, codigo]);
  try {
    assert.equal((await owner.query('SELECT 1 FROM logistics_cells WHERE laboratory_id=$1 AND id=$2', [config.labId, celda])).rowCount, 1);
    assert.equal((await propio.query('SELECT 1 FROM logistics_cells WHERE id=$1', [celda])).rowCount, 1);
    assert.equal((await otro.query('SELECT count(*)::int AS n FROM logistics_cells')).rows[0].n, 0);
    assert.equal((await sin.query('SELECT count(*)::int AS n FROM logistics_cells')).rows[0].n, 0);
    assert.equal((await otro.query('UPDATE logistics_cells SET capacity=2 WHERE laboratory_id=$1 AND id=$2', [config.labId, celda])).rowCount, 0);
    // El rol runtime no tiene DELETE sobre Logística (nada se borra): se concede dentro de una transacción que se deshace,
    // para comprobar que la política, y no solo el privilegio, impide borrar filas ajenas.
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query('GRANT DELETE ON public.logistics_cells TO innovatech_api');
      await c.query('SET LOCAL ROLE innovatech_api');
      await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [randomUUID()]);
      assert.equal((await c.query('DELETE FROM logistics_cells WHERE laboratory_id=$1 AND id=$2', [config.labId, celda])).rowCount, 0);
      await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [config.labId]);
      assert.equal((await c.query('DELETE FROM logistics_cells WHERE laboratory_id=$1 AND id=$2', [config.labId, celda])).rowCount, 1);
    } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
    assert.equal((await owner.query('SELECT capacity FROM logistics_cells WHERE laboratory_id=$1 AND id=$2', [config.labId, celda])).rows[0].capacity, 1);
  } finally {await owner.query('DELETE FROM logistics_cells WHERE laboratory_id=$1 AND id=$2', [config.labId, celda]);}
});

test('las huellas incluyen RLS y políticas, siguen vigentes y Salud reutiliza con la variable presente', async () => {
  const huellas = ['health_production_fingerprint', 'health_custody_fingerprint', 'health_material_fingerprint',
    'inventory_demand_original_fingerprint', 'history_change_fingerprint', 'unit_change_fingerprint'];
  for (const h of huellas) assert.match((await owner.query(`SELECT public.${h}() AS h`)).rows[0].h, /^[0-9a-f]{32}$/, h);
  const valida = (await propio.query(`SELECT public.health_production_valid($1) AS produccion,public.health_custody_valid($1) AS custodia,
    public.health_material_valid($1) AS material,public.inventory_demand_original_valid($1) AS demanda,
    public.history_change_valid() AS historial,public.unit_change_valid() AS unidades`, [config.labId])).rows[0];
  assert.deepEqual(valida, {produccion: true, custodia: true, material: true, demanda: true, historial: true, unidades: true});
  // Apagar RLS o cambiar su política en una tabla vigilada cambia la huella; deshacerlo la devuelve. (`inventory_custody_entries` ya
  // tiene RLS desde la 246: se parte de su estado vigente, no de una tabla sin RLS.)
  const c = await owner.connect();
  try {
    const antes = (await c.query('SELECT public.health_custody_fingerprint() AS h')).rows[0].h;
    // ALTER TABLE y ALTER POLICY toman ACCESS EXCLUSIVE sobre la tabla vigilada: no hay forma de alterar su huella sin ello.
    // Se limita con lock_timeout corto (falla rápido en vez de esperar) y la transacción se deshace; corre solo en el arnés aislado.
    await c.query('BEGIN');
    await c.query("SET LOCAL lock_timeout='2s'");
    await c.query('ALTER TABLE public.inventory_custody_entries DISABLE ROW LEVEL SECURITY');
    const sinRls = (await c.query('SELECT public.health_custody_fingerprint() AS h')).rows[0].h;
    await c.query('ALTER TABLE public.inventory_custody_entries ENABLE ROW LEVEL SECURITY');
    assert.equal((await c.query('SELECT public.health_custody_fingerprint() AS h')).rows[0].h, antes);
    await c.query('ALTER POLICY rls_laboratorio ON public.inventory_custody_entries USING (true)');
    const politicaDistinta = (await c.query('SELECT public.health_custody_fingerprint() AS h')).rows[0].h;
    await c.query('ROLLBACK');
    assert.equal(new Set([antes, sinRls, politicaDistinta]).size, 3);
    assert.equal((await c.query('SELECT public.health_custody_fingerprint() AS h')).rows[0].h, antes);
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});
