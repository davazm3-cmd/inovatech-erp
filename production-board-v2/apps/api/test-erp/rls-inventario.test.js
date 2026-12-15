import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {poolRuntime, dbConLaboratorio} from '../src/conexiones.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

// RLS etapa 2, tanda 3 (DV-1130-04 y DV-1201-05, migración 246): Inventario. El rol runtime solo ve y escribe las filas de
// `innovatech.laboratory_id`; sin la variable o con otro laboratorio ve cero filas. El propietario (superusuario) se salta RLS.
// Requisito (a): las funciones invoker que leen la tanda y sirven a los comparadores de Salud fallan cerrado (42501) sin la
// variable de sesión, y `inventory_demand_original_valid` devuelve falso. Las cuatro vistas pasan a `security_invoker`.
const TABLAS = `c.relnamespace='public'::regnamespace AND c.relkind='r' AND (c.relname ~ '^(inventory|stock|supplier|sku)'
  OR c.relname='warehouses') AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id'
  AND NOT a.attisdropped)`;
const VISTAS = ['inventory_pending_demand', 'inventory_consumptions_net', 'inventory_purchase_receipt_lines_net', 'inventory_initial_load_lines_net'];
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
    await c.query('GRANT UPDATE, DELETE ON public.stock_lots, public.inventory_locations TO innovatech_api');
    await c.query("SET LOCAL session_replication_role='replica'");
    await fixture(c);
    await c.query("SET LOCAL session_replication_role='origin'");
    await c.query('SET LOCAL ROLE innovatech_api');
    return await fn(c, lab => c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]));
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
}

// Ciclo común: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra; con la propia sí se ve.
async function cicloTabla({tabla, insertar, valores, consulta, ids, actualizar, soloAjeno = false, borrable = true}) {
  await assert.rejects(sin.query(insertar, valores), {code: '42501'});
  await assert.rejects(otro.query(insertar, valores), {code: '42501'});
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
    await assert.rejects(c.query(insertar, [randomUUID(), ...valores.slice(1)]), {code: '42501'});
    await c.query('ROLLBACK TO SAVEPOINT ajeno');
    // Los disparadores de la tabla pueden vetar la edición propia del runtime (no es lo que se prueba aquí): se omite si `soloAjeno`.
    if (!soloAjeno) {
      assert.equal((await c.query(actualizar, ids)).rowCount, 1, `${tabla}: UPDATE propio`);
      if (borrable) assert.equal((await c.query(`DELETE FROM ${tabla} WHERE id=$1`, [ids[0]])).rowCount, 1, `${tabla}: DELETE propio`);
    }
  });
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM ${tabla} WHERE id=$1`, [ids[0]])).rows[0].n, 0);
}

test('stock_lots: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const sku = (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [config.labId])).rows[0].id;
  const lote = randomUUID();
  const total = (await owner.query('SELECT count(*)::int AS n FROM stock_lots')).rows[0].n;
  assert.ok(total >= 1, 'el propietario ve los lotes sembrados (se salta RLS)');
  assert.equal((await sin.query('SELECT count(*)::int AS n FROM stock_lots')).rows[0].n, 0);
  assert.equal((await otro.query('SELECT count(*)::int AS n FROM stock_lots')).rows[0].n, 0);
  assert.equal((await propio.query('SELECT count(*)::int AS n FROM stock_lots')).rows[0].n, total);
  await cicloTabla({tabla: 'stock_lots', insertar: 'INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5)',
    valores: [config.labId, lote, sku, 'RLS-' + lote.slice(0, 8), '2099-01-01'], consulta: 'SELECT count(*)::int AS n FROM stock_lots WHERE id=$1', ids: [lote],
    actualizar: "UPDATE stock_lots SET code=code||'x' WHERE id=$1", soloAjeno: true});
});

test('inventory_locations: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const ubicacion = randomUUID();
  await cicloTabla({tabla: 'inventory_locations', insertar: 'INSERT INTO inventory_locations(laboratory_id,id,warehouse_id,code,label) VALUES($1,$2,$3,$4,$5)',
    valores: [config.labId, ubicacion, ALMACEN_PRINCIPAL, 'R' + ubicacion.slice(0, 8), 'Prueba RLS'],
    consulta: 'SELECT count(*)::int AS n FROM inventory_locations WHERE id=$1', ids: [ubicacion],
    actualizar: "UPDATE inventory_locations SET label=label||'x',revision=revision+1 WHERE id=$1", borrable: false});
});

test('todas las tablas de la tanda tienen RLS (sin FORCE) y una sola política del rol runtime; laboratory_context sigue fuera', async () => {
  const filas = (await owner.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
      (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS politicas,
      (SELECT pg_get_expr(p.polqual,p.polrelid)||'|'||pg_get_expr(p.polwithcheck,p.polrelid) FROM pg_policy p WHERE p.polrelid=c.oid LIMIT 1) AS expr,
      (SELECT string_agg(DISTINCT r.rolname,',') FROM pg_policy p CROSS JOIN LATERAL unnest(p.polroles) o(oid) JOIN pg_roles r ON r.oid=o.oid
        WHERE p.polrelid=c.oid) AS roles
    FROM pg_class c WHERE ${TABLAS} ORDER BY 1`)).rows;
  assert.equal(filas.length, 61, `${filas.length} tablas`);
  for (const f of filas) {
    assert.equal(f.relrowsecurity, true, f.relname);
    assert.equal(f.relforcerowsecurity, false, f.relname);
    assert.equal(f.politicas, 1, f.relname);
    assert.equal(f.expr, '(laboratory_id = laboratorio_sesion())|(laboratory_id = laboratorio_sesion())', f.relname);
    assert.equal(f.roles, 'innovatech_api', f.relname);
  }
  for (const necesaria of ['stock_lots', 'stock_balances', 'stock_movements', 'skus', 'warehouses', 'inventory_consumptions', 'inventory_custody_entries',
    'inventory_work_demand_current_lines', 'supplier_invoices']) assert.ok(filas.some(f => f.relname === necesaria), necesaria);
  assert.equal((await owner.query("SELECT relrowsecurity FROM pg_class WHERE oid='public.laboratory_context'::regclass")).rows[0].relrowsecurity, false);
  // Con RLS en la instalación al menos logística 16 + captura y órdenes 77 + inventario 55 (las tandas siguientes suman); las 61 de esta son exactas arriba (55 + 1 de D21 + 5 de D16).
  assert.ok((await owner.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace='public'::regnamespace AND relrowsecurity")).rows[0].n >= 149);
  // Las vistas leen con la política de quien las consulta; con el rol runtime sin variable no ven filas.
  for (const v of VISTAS) {
    const opciones = (await owner.query('SELECT reloptions FROM pg_class WHERE oid=$1::regclass', ['public.' + v])).rows[0].reloptions;
    assert.ok(opciones?.includes('security_invoker=true'), `${v} sin security_invoker`);
    assert.equal((await sin.query(`SELECT count(*)::int AS n FROM ${v}`)).rows[0].n, 0, `${v} sin variable`);
    assert.equal((await otro.query(`SELECT count(*)::int AS n FROM ${v}`)).rows[0].n, 0, `${v} otro laboratorio`);
    assert.equal((await propio.query(`SELECT count(*)::int AS n FROM ${v}`)).rows[0].n, (await owner.query(`SELECT count(*)::int AS n FROM ${v}`)).rows[0].n, v);
  }
  assert.ok((await owner.query('SELECT count(*)::int AS n FROM inventory_consumptions_net')).rows[0].n >= 1, 'la semilla tiene consumos para comparar la vista');
});

test('requisito (a): sin variable de sesión o con otro laboratorio las funciones invoker que leen la tanda fallan cerrado', async () => {
  const lab = config.labId;
  const obra = (await owner.query('SELECT id FROM works WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [lab])).rows[0].id;
  const sku = (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [lab])).rows[0].id;
  const llamadas = [
    ['inventory_material_line', 'SELECT * FROM inventory_material_line($1,$2,$3)', [lab, obra, sku]],
    ['inventory_material_lines', 'SELECT * FROM inventory_material_lines($1,NULL)', [lab]],
    ['inventory_consumptions_net_bulk', 'SELECT * FROM inventory_consumptions_net_bulk($1)', [lab]],
    ['inventory_estimated_quantity', 'SELECT inventory_estimated_quantity($1,$2,$3) AS q', [lab, obra, sku]],
    ['health_material_canonical', 'SELECT * FROM health_material_canonical($1,NULL)', [lab]],
    ['health_material_work_canonical', 'SELECT * FROM health_material_work_canonical($1,$2)', [lab, obra]],
    ['health_custody_delivery_canonical', 'SELECT * FROM health_custody_delivery_canonical($1,NULL)', [lab]],
    ['health_custody_delivery_ledger', 'SELECT * FROM health_custody_delivery_ledger($1)', [lab]],
    ['health_custody_consumption_ledger', 'SELECT * FROM health_custody_consumption_ledger($1)', [lab]],
  ];
  for (const [nombre, sql, args] of llamadas) {
    await assert.rejects(sin.query(sql, args), {code: '42501'}, `${nombre} sin variable`);
    await assert.rejects(otro.query(sql, args), {code: '42501'}, `${nombre} otro laboratorio`);
    // Con la variable propia da lo mismo que el propietario (que no depende de RLS).
    const orden = filas => filas.map(f => [JSON.stringify(f), f]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, f]) => f);
    const delPropietario = orden((await owner.query(sql, args)).rows), delRuntime = orden((await propio.query(sql, args)).rows);
    assert.deepEqual(delRuntime, delPropietario, `${nombre}: el runtime con su variable difiere del propietario`);
  }
  assert.ok((await owner.query('SELECT count(*)::int AS n FROM inventory_material_lines($1,NULL)', [lab])).rows[0].n >= 1, 'la semilla tiene líneas de material');
  // Desde un propietario o una función SECURITY DEFINER no hay RLS que aplicar: la guarda no estorba.
  assert.equal((await owner.query('SELECT laboratorio_exigido($1,$2::regclass) AS ok', [randomUUID(), 'public.works'])).rows[0].ok, true);
  // inventory_demand_original_valid devuelve falso, nunca «válido» por ver cero filas.
  const valida = pool => pool.query(`SELECT public.health_production_valid($1) AS produccion,public.health_custody_valid($1) AS custodia,
    public.health_material_valid($1) AS material,public.inventory_demand_original_valid($1) AS demanda,
    public.history_change_valid() AS historial,public.unit_change_valid() AS unidades`, [lab]).then(r => r.rows[0]);
  // `nucleo-piloto-r3` deja, en una base compartida, un encabezado de demanda inválido que hace falsa la validez del propietario.
  const referencia = await valida(owner);
  const encabezadoInvalido = (await owner.query('SELECT 1 FROM inventory_demand_original_headers WHERE laboratory_id=$1 AND NOT valid LIMIT 1', [lab])).rowCount > 0;
  if (!encabezadoInvalido) assert.equal(referencia.demanda, true, 'con la base limpia, la demanda original del propietario es válida');
  assert.deepEqual({...referencia, demanda: true}, {produccion: true, custodia: true, material: true, demanda: true, historial: true, unidades: true});
  assert.deepEqual(await valida(propio), referencia);
  assert.equal((await sin.query('SELECT public.inventory_demand_original_valid($1) AS v', [lab])).rows[0].v, false);
  assert.equal((await otro.query('SELECT public.inventory_demand_original_valid($1) AS v', [lab])).rows[0].v, false);
  assert.equal((await sin.query('SELECT count(*)::int AS n FROM inventory_work_demand_current')).rows[0].n, 0);
  // Las demás `*_valid` comparan la huella del catálogo con el certificado: no leen filas de la tanda ni dan «válido» por vacío.
  const sinVariable = await valida(sin);
  assert.equal(sinVariable.demanda, false);
  // Desde la 249 `health_*_state` tiene RLS: sin variable no se ve el certificado y la validez da falso (falla cerrado, nunca «válido»).
  assert.equal(sinVariable.produccion, false);
  assert.equal(sinVariable.custodia, false);
  assert.equal(sinVariable.material, false);
  // Quitar la política de una tabla vigilada invalida el certificado correspondiente (falla cerrado).
  const c = await owner.connect();
  try {
    for (const [tabla, esperado] of [['inventory_custody_entries', {custodia: false, unidades: true}],
      ['inventory_consumptions', {material: false, unidades: false}], ['inventory_work_demand_current_lines', {material: false, demanda: false, unidades: false}]]) {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout='2s'");
      await c.query(`DROP POLICY rls_laboratorio ON public.${tabla}`);
      const r = (await c.query(`SELECT public.health_custody_valid($1) AS custodia,public.health_material_valid($1) AS material,
        public.inventory_demand_original_valid($1) AS demanda,public.unit_change_valid() AS unidades`, [lab])).rows[0];
      await c.query('ROLLBACK');
      for (const [k, v] of Object.entries(esperado)) assert.equal(r[k], v, `${tabla}: ${k}`);
    }
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});

test('laboratorio_exigido: PUBLIC no tiene EXECUTE y el rol runtime sí', async () => {
  const r = (await owner.query(`SELECT has_function_privilege('public', 'public.laboratorio_exigido(uuid,regclass)', 'EXECUTE') AS publico,
    has_function_privilege('innovatech_api', 'public.laboratorio_exigido(uuid,regclass)', 'EXECUTE') AS api`)).rows[0];
  assert.equal(r.publico, false);
  assert.equal(r.api, true);
});

test('SET row_security = off con la variable vacía no abre inventory_material_lines: falla cerrado', async () => {
  const c = await sin.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('innovatech.laboratory_id','',true)");
    await c.query('SET LOCAL row_security = off');
    // Con row_security off y RLS aplicable, PostgreSQL falla en la lectura (o la guarda lo hace antes): nunca devuelve filas.
    await assert.rejects(c.query('SELECT * FROM inventory_material_lines($1,NULL)', [config.labId]), {code: /^(42501|0LP01)$/});
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});

test('las huellas de Salud incluyen RLS: apagar RLS en una tabla vigilada cambia solo las huellas que la vigilan', async () => {
  const huellas = {production: 'health_production_fingerprint', custody: 'health_custody_fingerprint', material: 'health_material_fingerprint',
    demand: 'inventory_demand_original_fingerprint', history: 'history_change_fingerprint', unit: 'unit_change_fingerprint'};
  // Medido tabla por tabla al construir la 246. Las demás tablas de la tanda no están vigiladas y no mueven ninguna huella.
  const medido = {
    stock_reservations: ['material', 'unit'], inventory_delivery_custody: ['unit'], inventory_consumption_inutilizations: ['material', 'unit'],
    inventory_consumptions: ['material', 'unit'], inventory_capture_corrections: ['material', 'unit'], inventory_custody_entries: ['custody'],
    inventory_demand_differences: ['material', 'unit'], inventory_work_demand_current: ['demand', 'unit'],
    inventory_work_demand_current_lines: ['material', 'demand', 'unit'], inventory_demand_original_headers: ['demand'],
    inventory_demand_original_pairs: ['demand'], inventory_demand_original_state: ['demand'],
    // 263 (materiales de Consumo incrementales): artículos, lotes y movimientos son fuentes de Unidades.
    skus: ['unit'], stock_lots: ['unit'], stock_movements: ['unit']};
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
  // Las vistas en security_invoker no mueven ninguna huella (reloptions no entra en pg_get_viewdef).
  const c2 = await owner.connect();
  try {
    await c2.query('BEGIN');
    await c2.query("SET LOCAL lock_timeout='2s'");
    for (const v of VISTAS) await c2.query(`ALTER VIEW public.${v} RESET (security_invoker)`);
    for (const [k, f] of Object.entries(huellas)) assert.equal((await c2.query(`SELECT public.${f}() AS h`)).rows[0].h, antes[k], `vista: ${k}`);
    await c2.query('ROLLBACK');
  } finally {await c2.query('ROLLBACK').catch(() => {}); c2.release();}
});
