import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, config, USERS} from './helpers.js';
import {poolRuntime, dbConLaboratorio} from '../src/conexiones.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

// RLS etapa 2, tanda 5 (DV-1130-04 y DV-1201-05, migración 248): Clientes, catálogo y finanzas. El rol runtime solo ve y escribe las
// filas de `innovatech.laboratory_id`; sin la variable o con otro laboratorio ve cero filas. El propietario (superusuario) se salta RLS.
// Requisito (a): las funciones invoker que leen la tanda (`require_command_authority*`, `inventory_require_authority`) y el disparador
// `guard_collection_decision` fallan cerrado sin la variable de sesión; ninguna da «válido» por ver cero filas.
const TABLAS_TANDA = `catalog_exocad_versions catalog_item_route_alternates catalog_item_routing catalog_item_version_roles
  catalog_item_versions catalog_items catalog_price_reviews charge_credits
  charges collection_activities collection_cases collection_decision_reversals
  collection_decisions crm_notes customer_account_state customer_branches
  customer_contacts customer_dentists customer_portal_policy_versions customer_portal_settings
  customer_price_visibility_versions customer_profiles customers
  dentist_profiles dentists equipment equipment_alert_notices
  equipment_blocks equipment_events equipment_maintenance_plans equipment_usage_records
  equipment_work_order_lines equipment_work_orders event_deliveries event_retries
  exocad_pilot_tests incorporation_config incorporation_config_versions manual_payment_grant_events
  manual_payment_grant_operations manual_payment_grant_state operations patient_data_exports
  payment_applications payments price_list_items price_lists
  recepcion_intent_closures recipe_lines recipe_versions recipes
  removable_major_connectors removable_size_cells resolucion_intent_closures resolution_rectifications
  resume_audit surtido_intent_closures tech_catalog_items tech_catalog_versions`.split(/\s+/);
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
    await c.query('GRANT INSERT, UPDATE, DELETE ON public.customers, public.price_lists, public.equipment_events, public.crm_notes TO innovatech_api');
    await c.query("SET LOCAL session_replication_role='replica'");
    await fixture(c);
    await c.query("SET LOCAL session_replication_role='origin'");
    await c.query('SET LOCAL ROLE innovatech_api');
    return await fn(c, lab => c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]));
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
}

// Ciclo común: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra; con la propia sí se ve.
async function cicloTabla({tabla, insertar, valores, consulta, ids, actualizar, soloAjeno = false, borrable = true}) {
  await comoRuntime(c => c.query(insertar, valores), async (c, variable) => {
    // Con INSERT concedido (varias tablas solo se escriben por funciones DEFINER), sin variable o con otro laboratorio RLS rechaza.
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
    assert.equal((await c.query(`DELETE FROM ${tabla} WHERE id=$1`, [ids[0]])).rowCount, 0, `${tabla}: DELETE ajeno`);
    await variable(config.labId);
    assert.equal((await c.query(consulta, ids)).rows[0].n, 1, `${tabla}: con la variable propia`);
    // WITH CHECK: con la variable propia no se escribe una fila de otro laboratorio.
    await c.query('SAVEPOINT ajeno');
    await assert.rejects(c.query(insertar, [randomUUID(), ...valores.slice(1)]), {code: '42501', message: /row-level security/});
    await c.query('ROLLBACK TO SAVEPOINT ajeno');
    // Los disparadores de la tabla pueden vetar la edición propia del runtime (no es lo que se prueba aquí): se omite si `soloAjeno`.
    // Las UPDATE y DELETE propias de esas tablas las cubren las suites de API de cada módulo.
    if (!soloAjeno) {
      assert.equal((await c.query(actualizar, ids)).rowCount, 1, `${tabla}: UPDATE propio`);
      if (borrable) assert.equal((await c.query(`DELETE FROM ${tabla} WHERE id=$1`, [ids[0]])).rowCount, 1, `${tabla}: DELETE propio`);
    }
  });
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM ${tabla} WHERE id=$1`, [ids[0]])).rows[0].n, 0);
}


test('customers: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const id = randomUUID();
  const total = (await owner.query('SELECT count(*)::int AS n FROM customers')).rows[0].n;
  assert.ok(total >= 1, 'el propietario ve los clientes sembrados (se salta RLS)');
  assert.equal((await sin.query('SELECT count(*)::int AS n FROM customers')).rows[0].n, 0);
  assert.equal((await otro.query('SELECT count(*)::int AS n FROM customers')).rows[0].n, 0);
  assert.equal((await propio.query('SELECT count(*)::int AS n FROM customers')).rows[0].n, total);
  await cicloTabla({tabla: 'customers', insertar: 'INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,$3,$4)',
    valores: [config.labId, id, 'clinic', 'Clínica de prueba RLS'], consulta: 'SELECT count(*)::int AS n FROM customers WHERE id=$1', ids: [id],
    actualizar: "UPDATE customers SET display_name=display_name||'x' WHERE id=$1", soloAjeno: true});
});

test('price_lists: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const id = randomUUID();
  await cicloTabla({tabla: 'price_lists', insertar: 'INSERT INTO price_lists(laboratory_id,id,code,name) VALUES($1,$2,$3,$4)',
    valores: [config.labId, id, 'rls' + id.slice(0, 8), 'Lista RLS'], consulta: 'SELECT count(*)::int AS n FROM price_lists WHERE id=$1', ids: [id],
    actualizar: "UPDATE price_lists SET name=name||'x' WHERE id=$1", soloAjeno: true});
});

test('crm_notes: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const id = randomUUID(), cliente = (await owner.query('SELECT id FROM customers WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [config.labId])).rows[0].id;
  await cicloTabla({tabla: 'crm_notes', insertar: 'INSERT INTO crm_notes(laboratory_id,id,entity,entity_id,kind,body,author_id,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    valores: [config.labId, id, 'cliente', cliente, 'nota', 'Nota RLS', USERS.admin, randomUUID()], consulta: 'SELECT count(*)::int AS n FROM crm_notes WHERE id=$1', ids: [id],
    actualizar: "UPDATE crm_notes SET body=body||'x' WHERE id=$1", soloAjeno: true});
});

test('equipment_events: sin variable o con otro laboratorio no se ve, no se inserta, no se actualiza y no se borra', async () => {
  const id = randomUUID(), equipo = (await owner.query('SELECT id FROM equipment WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [config.labId])).rows[0].id;
  await cicloTabla({tabla: 'equipment_events', insertar: 'INSERT INTO equipment_events(laboratory_id,id,equipment_id,type,title,actor_id,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
    valores: [config.labId, id, equipo, 'alta', 'Evento RLS', USERS.admin, randomUUID()], consulta: 'SELECT count(*)::int AS n FROM equipment_events WHERE id=$1', ids: [id],
    actualizar: "UPDATE equipment_events SET title=title||'x' WHERE id=$1", soloAjeno: true});
});

test('todas las tablas de la tanda tienen RLS (sin FORCE) y una sola política del rol runtime; laboratory_context sigue fuera', async () => {
  const filas = (await owner.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
      (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS politicas,
      (SELECT pg_get_expr(p.polqual,p.polrelid)||'|'||pg_get_expr(p.polwithcheck,p.polrelid) FROM pg_policy p WHERE p.polrelid=c.oid LIMIT 1) AS expr,
      (SELECT string_agg(DISTINCT r.rolname,',') FROM pg_policy p CROSS JOIN LATERAL unnest(p.polroles) o(oid) JOIN pg_roles r ON r.oid=o.oid
        WHERE p.polrelid=c.oid) AS roles
    FROM pg_class c WHERE ${TABLAS} ORDER BY 1`)).rows;
  assert.equal(filas.length, 59, `${filas.length} tablas`);
  assert.equal(TABLAS_TANDA.length, 59); // 257 borra customer_urgency_versions
  for (const f of filas) {
    assert.equal(f.relrowsecurity, true, f.relname);
    assert.equal(f.relforcerowsecurity, false, f.relname);
    assert.equal(f.politicas, 1, f.relname);
    assert.equal(f.expr, '(laboratory_id = laboratorio_sesion())|(laboratory_id = laboratorio_sesion())', f.relname);
    assert.equal(f.roles, 'innovatech_api', f.relname);
  }
  // Ninguna tabla de estos prefijos con `laboratory_id` queda sin RLS (una tabla futura debe entrar en la lista de la migración).
  const sinRls = (await owner.query(`SELECT c.relname FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND NOT c.relrowsecurity
    AND c.relname ~ '^(customer|dentist|catalog_|price_list|crm_|tech_catalog|removable_|recipe|collection_|charge|payment|equipment|invoice|cfdi|credit|discount|operations$|event_deliveries|event_retries|resolution_rectifications|resume_audit|.*_intent_closures|exocad_pilot_tests|manual_payment_grant_|patient_data_exports|incorporation_config)'
    AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND NOT a.attisdropped) ORDER BY 1`)).rows.map(r => r.relname);
  assert.deepEqual(sinRls, [], 'tablas de Clientes, catálogo y finanzas con laboratory_id sin RLS');
  assert.equal((await owner.query("SELECT relrowsecurity FROM pg_class WHERE oid='public.laboratory_context'::regclass")).rows[0].relrowsecurity, false);
  // Las que esta tanda dejó para la tanda 6 y para «al final» entraron en la 249 (rls-plataforma-salud.test.js).
  for (const despues of ['sites', 'users', 'attachments', 'health_changes', 'history_changes', 'history_new_orders', 'unit_changes']) {
    assert.equal((await owner.query('SELECT relrowsecurity FROM pg_class WHERE oid=$1::regclass', ['public.' + despues])).rows[0].relrowsecurity, true, despues);
  }
  // Con RLS en la instalación al menos logística 16 + captura y órdenes 77 + inventario 55 + producción y calidad 40 + esta tanda 59.
  assert.ok((await owner.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace='public'::regnamespace AND relrowsecurity")).rows[0].n >= 249);
  for (const t of ['customers', 'dentists', 'catalog_items', 'catalog_item_versions', 'price_list_items', 'tech_catalog_items', 'operations']) {
    const propias = (await owner.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
    assert.ok(propias >= 1, `la semilla tiene filas en ${t}`);
    assert.equal((await sin.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} sin variable`);
    assert.equal((await otro.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} otro laboratorio`);
    assert.equal((await propio.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, propias, t);
  }
  // Ninguna vista lee estas tablas con los privilegios de su dueño: las que hay (inventory_*) siguen en security_invoker.
  for (const v of ['inventory_pending_demand', 'inventory_consumptions_net', 'inventory_purchase_receipt_lines_net', 'inventory_initial_load_lines_net']) {
    assert.ok((await owner.query('SELECT reloptions FROM pg_class WHERE oid=$1::regclass', ['public.' + v])).rows[0].reloptions?.includes('security_invoker=true'), v);
  }
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('v','m')")).rows[0].n, 4);
});

test('requisito (a): sin variable de sesión o con otro laboratorio las funciones invoker que leen la tanda fallan cerrado', async () => {
  const lab = config.labId, actor = USERS.admin, op = randomUUID();
  // Reserva de una operación (como lo hace el comando) con la variable propia; sin variable o con otro laboratorio no se ve y se rechaza.
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL session_replication_role='replica'");
    await c.query('INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,$4,$5)', [lab, actor, op, 'registrarDecisionCobranza', 'x']);
    // El actor tiene el permiso (concesión dentro de la transacción, que se deshace): así el único motivo posible del rechazo es no ver la reserva.
    await c.query(`INSERT INTO user_grants(laboratory_id,id,user_id,permission,scope) VALUES($1,$2,$3,'cobranza.decidir','laboratorio')`, [lab, randomUUID(), actor]);
    // El rol runtime no ejecuta estas funciones (las llaman las DEFINER, con RLS omitido): se le concede EXECUTE solo en esta transacción.
    await c.query('GRANT EXECUTE ON FUNCTION require_command_authority(uuid,uuid,uuid,text,text), require_command_authority_any(uuid,uuid,uuid,text[],text), inventory_require_authority(uuid,uuid,uuid,text[],text[]) TO innovatech_api');
    // Cada función revisa al actor y la reserva en su propio orden: la primera tabla que consulta, ya bajo RLS, decide el mensaje exacto.
    const rechazoSinVariable = {
      require_command_authority: /NO_AUTORIZADO: actor inactivo o ajeno/,
      require_command_authority_any: /NO_AUTORIZADO: operación no reservada por el comando/,
      inventory_require_authority: /NO_AUTORIZADO: actor inactivo o ajeno/,
    };
    for (const [nombre, sql, args] of [
      ['require_command_authority', 'SELECT require_command_authority($1,$2,$3,$4,$5)', [lab, actor, op, 'registrarDecisionCobranza', 'cobranza.decidir']],
      ['require_command_authority_any', 'SELECT require_command_authority_any($1,$2,$3,$4::text[],$5)', [lab, actor, op, ['registrarDecisionCobranza'], 'cobranza.decidir']],
      ['inventory_require_authority', 'SELECT inventory_require_authority($1,$2,$3,$4::text[],$5::text[])', [lab, actor, op, ['registrarDecisionCobranza'], ['cobranza.decidir']]]]) {
      // Desde la 249 `users` también tiene RLS: sin la variable o con otro laboratorio la función no ve al actor y rechaza antes («actor inactivo
      // o ajeno»): el rechazo llega antes que la consulta a `operations` (031:19-26). El control positivo conserva la llamada que pasa; el caso
      // de después (sin reserva visible) demuestra que es la RLS de `operations` la que se nota.
      await c.query('SAVEPOINT s');
      await c.query('SET LOCAL ROLE innovatech_api');
      await c.query("SELECT set_config('innovatech.laboratory_id','',true)");
      await assert.rejects(c.query(sql, args), rechazoSinVariable[nombre], `${nombre} sin variable`);
      await c.query('ROLLBACK TO SAVEPOINT s');
      await c.query('SET LOCAL ROLE innovatech_api');
      await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [randomUUID()]);
      await assert.rejects(c.query(sql, args), rechazoSinVariable[nombre], `${nombre} otro laboratorio`);
      await c.query('ROLLBACK TO SAVEPOINT s');
      // Control positivo: con la variable propia y la misma operación la llamada pasa.
      await c.query('SET LOCAL ROLE innovatech_api');
      await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]);
      await c.query(sql, args);
      await c.query('ROLLBACK TO SAVEPOINT s');
    }
    // Con `users` visible (variable propia) pero `operations` sin política (RLS sin política oculta todo), el runtime no ve la reserva y las tres
    // funciones rechazan con el mensaje de operación no reservada: es la RLS de `operations` la que se nota.
    await c.query('SAVEPOINT sin_politica');
    await c.query('DROP POLICY rls_laboratorio ON public.operations');
    await c.query('SET LOCAL ROLE innovatech_api');
    await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]);
    for (const [nombre, sql, args] of [
      ['require_command_authority', 'SELECT require_command_authority($1,$2,$3,$4,$5)', [lab, actor, op, 'registrarDecisionCobranza', 'cobranza.decidir']],
      ['require_command_authority_any', 'SELECT require_command_authority_any($1,$2,$3,$4::text[],$5)', [lab, actor, op, ['registrarDecisionCobranza'], 'cobranza.decidir']],
      ['inventory_require_authority', 'SELECT inventory_require_authority($1,$2,$3,$4::text[],$5::text[])', [lab, actor, op, ['registrarDecisionCobranza'], ['cobranza.decidir']]]]) {
      await c.query('SAVEPOINT f');
      await assert.rejects(c.query(sql, args), /NO_AUTORIZADO: operación no reservada por el comando/, `${nombre} sin reserva visible`);
      await c.query('ROLLBACK TO SAVEPOINT f');
    }
    await c.query('ROLLBACK TO SAVEPOINT sin_politica');
    // Con la variable propia ve la reserva (la autorización se decide por el permiso, no por RLS).
    await c.query('SET LOCAL ROLE innovatech_api');
    await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]);
    assert.equal((await c.query('SELECT count(*)::int AS n FROM operations WHERE operation_id=$1', [op])).rows[0].n, 1);
    await c.query('RESET ROLE');
    await c.query("SELECT set_config('innovatech.laboratory_id','',true)");
    await c.query('SET LOCAL ROLE innovatech_api');
    assert.equal((await c.query('SELECT count(*)::int AS n FROM operations WHERE operation_id=$1', [op])).rows[0].n, 0, 'sin variable no se ve la reserva');
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  // El propietario (que no depende de RLS) autoriza la misma reserva: la función no cambió.
  const d = await owner.connect();
  try {
    await d.query('BEGIN');
    await d.query("SET LOCAL session_replication_role='replica'");
    await d.query('INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,$4,$5)', [lab, actor, op, 'registrarDecisionCobranza', 'x']);
    const permiso = (await d.query("SELECT permission FROM role_permissions WHERE laboratory_id=$1 AND scope='laboratorio' LIMIT 1", [lab])).rows[0]?.permission;
    assert.ok(permiso, 'la semilla tiene un permiso de alcance laboratorio');
    await d.query(`INSERT INTO user_grants(laboratory_id,id,user_id,permission,scope) VALUES($1,$4,$2,$3,'laboratorio')`, [lab, actor, permiso, randomUUID()]);
    await d.query('SELECT require_command_authority($1,$2,$3,$4,$5)', [lab, actor, op, 'registrarDecisionCobranza', permiso]);
  } finally {await d.query('ROLLBACK').catch(() => {}); d.release();}
});

test('guard_collection_decision (069/070): sin variable o con otro laboratorio falla cerrado antes de decidir', async () => {
  const lab = config.labId, decision = [lab, randomUUID(), randomUUID(), USERS.finanzas, randomUUID(), 'se_cobra', 1];
  const insertar = 'INSERT INTO collection_decisions(laboratory_id,id,charge_id,decided_by,operation_id,decision,amount) VALUES($1,$2,$3,$4,$5,$6,$7)';
  // Fila de la operación visible solo con su laboratorio: el disparador (invoker) no la ve sin variable y lanza NO_AUTORIZADO.
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL session_replication_role='replica'");
    await c.query('INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,$4,$5)', [lab, USERS.finanzas, decision[4], 'registrarDecisionCobranza', 'x']);
    await c.query("SET LOCAL session_replication_role='origin'");
    await c.query('SET LOCAL ROLE innovatech_api');
    for (const v of ['', randomUUID()]) {
      await c.query('SAVEPOINT s');
      await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [v]);
      await assert.rejects(c.query(insertar, decision), /NO_AUTORIZADO/, `variable «${v}»`);
      await c.query('ROLLBACK TO SAVEPOINT s');
    }
    // Con la variable propia pasa la primera comprobación (la operación) y se detiene en la siguiente (el cargo no existe): lee con RLS.
    await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]);
    await assert.rejects(c.query(insertar, decision), /NO_POR_DECIDIR/);
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});

test('requisito (a): las funciones y vistas de Salud no leen estas tablas como el llamador', async () => {
  // Las `*_valid` solo comparan huellas con su certificado: el propietario y el runtime con su variable coinciden y están vigentes.
  const lab = config.labId;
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
    for (const tabla of ['customers', 'dentists', 'catalog_items', 'catalog_item_versions']) {
      await c.query('BEGIN');
      await c.query("SET LOCAL lock_timeout='2s'");
      await c.query(`DROP POLICY rls_laboratorio ON public.${tabla}`);
      const r = (await c.query('SELECT public.unit_change_valid() AS unidades')).rows[0];
      await c.query('ROLLBACK');
      assert.equal(r.unidades, false, tabla);
    }
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
});

test('las huellas de Salud incluyen RLS: apagar RLS en una tabla vigilada cambia solo las huellas que la vigilan', async () => {
  const huellas = {production: 'health_production_fingerprint', custody: 'health_custody_fingerprint', material: 'health_material_fingerprint',
    demand: 'inventory_demand_original_fingerprint', history: 'history_change_fingerprint', unit: 'unit_change_fingerprint'};
  // Medido tabla por tabla al construir la 248. Las demás tablas de la tanda no están vigiladas y no mueven ninguna huella.
  const medido = {catalog_items: ['unit'], catalog_item_versions: ['unit'], customers: ['unit'], dentists: ['unit']};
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
