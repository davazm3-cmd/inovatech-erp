import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {cargarConfig, ownerDb} from '../src/config.js';
import {assertAdminTarget, checkRuntimePrivilegeBoundary} from '../src/database-identity.js';
import {resolverLaboratorio} from '../src/laboratorio.js';
import {migrate} from '../src/migrate.js';
import {seed} from '../src/seed.js';
import {instalar} from '../src/instalar.js';
import {vincularIdentidad} from '../src/vincular-identidad.js';
import {ROLES} from '../src/roles-propuestos.js';
import {USUARIO_SISTEMA} from '../src/usuario-sistema.js';
import {crearZonasDeFabrica} from '../src/zonas-fabrica.js';
import {ZONAS_REPARTO_FABRICA} from '../../../shared/reparto-colores.mjs';

// Instalación real sobre una base desechable recién migrada, en el clúster desechable (node dev/erp/pruebas-aisladas.mjs):
// solo lo estructural, nada de datos de ejemplo; una sola vez; y la cuenta del administrador se puede volver a vincular.
const config = cargarConfig();
if (config.environment !== 'desarrollo' || config.db.port !== 55441 || config.db.database !== 'innovatech_erp_local') {
  throw new Error('Estas pruebas crean bases: solo con node dev/erp/pruebas-aisladas.mjs (clúster desechable).');
}
const creadas = [];
async function desechable() {
  const target = {...config, labId: null, db: {...config.db, database: `innovatech_erp_local_test_instalar_${randomUUID().replaceAll('-', '').slice(0, 8)}`}};
  assertAdminTarget(target);
  const admin = new pg.Pool(ownerDb(config));
  try {await admin.query(`CREATE DATABASE ${target.db.database} OWNER innovatech_owner`);} finally {await admin.end();}
  creadas.push(target.db.database);
  await migrate(target);
  return target;
}
after(async () => {
  const admin = new pg.Pool(ownerDb(config));
  try {for (const db of creadas) await admin.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);} finally {await admin.end();}
});

test('instalar: laboratorio, Administración y 10 roles propuestos, primer administrador, almacén predeterminado; sin datos de ejemplo', async () => {
  const target = await desechable();
  const r = await instalar(target, {adminNombre: 'Responsable del laboratorio', adminSubject: 'sub-admin-1', adminCorreo: 'responsable@ejemplo.test'});
  assert.equal(r.roles, 11);
  const db = new pg.Pool(ownerDb(target));
  try {
    const q = async (sql, p = []) => (await db.query(sql, p)).rows;
    assert.deepEqual(await q('SELECT id,environment FROM laboratory_context'), [{id: r.laboratory_id, environment: 'desarrollo'}]);
    const roles = (await q('SELECT label FROM roles ORDER BY label')).map(x => x.label);
    assert.equal(roles.length, 11);
    assert.deepEqual(roles.filter(l => !l.endsWith(' · propuesta')), [ROLES.administracion.label], 'solo Administración no es propuesta');
    const [admin] = await q(`SELECT u.display_name,i.issuer,i.subject,array_agg(DISTINCT r.label) AS roles,array_agg(DISTINCT g.permission) AS directos
      FROM users u JOIN user_identities i ON (i.laboratory_id,i.user_id)=(u.laboratory_id,u.id) JOIN user_roles ur ON (ur.laboratory_id,ur.user_id)=(u.laboratory_id,u.id)
      JOIN roles r ON (r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id) LEFT JOIN user_grants g ON (g.laboratory_id,g.user_id)=(u.laboratory_id,u.id)
      WHERE u.id=$1 GROUP BY u.display_name,i.issuer,i.subject`, [r.admin_user_id]);
    assert.deepEqual(admin, {display_name: 'Responsable del laboratorio', issuer: target.issuer, subject: 'sub-admin-1',
      roles: [ROLES.administracion.label], directos: ['configuracion.usuarios']});
    // Migración 245: tras instalar, con RLS en las tablas vigiladas, los seis certificados de Salud siguen válidos.
    assert.deepEqual((await q(`SELECT public.health_production_valid($1) AS produccion,public.health_custody_valid($1) AS custodia,
      public.health_material_valid($1) AS material,public.inventory_demand_original_valid($1) AS demanda,
      public.history_change_valid() AS historial,public.unit_change_valid() AS unidades`, [r.laboratory_id]))[0],
      {produccion: true, custodia: true, material: true, demanda: true, historial: true, unidades: true});
    // INV-01 (David, 2026-11-19): el laboratorio guarda el material en una sola bodega.
    assert.deepEqual(await q('SELECT id,code,display_name,is_default,active FROM warehouses'),
      [{id: r.warehouse_id, code: 'ALMACEN-PRINCIPAL', display_name: 'Bodega', is_default: true, active: true}]);
    // ESC-C4 (David, 2026-11-19): las 13 zonas de reparto del laboratorio con su color y sus días, editables.
    const zonas = await q("SELECT code,label,attributes FROM tech_catalog_items WHERE catalog_key='zonas' AND active ORDER BY ordinal");
    assert.deepEqual(zonas, ZONAS_REPARTO_FABRICA.map(z => ({code: z.code, label: z.label, attributes: {color: z.color, dias: [...z.dias]}})));
    assert.equal(await crearZonasDeFabrica(db, r.laboratory_id), 0, 'con zonas no crea otras');
    assert.deepEqual(await q('SELECT v.mode FROM incorporation_config c JOIN incorporation_config_versions v USING (laboratory_id,config_revision)'), [{mode: 'orden_completa'}]);
    // Nada que solo da el laboratorio: ni catálogo, ni clientes, ni artículos, ni recetas, ni ajustes, ni más usuarios.
    for (const t of ['catalog_items', 'customers', 'dentists', 'skus', 'recipe_versions', 'orders']) {
      assert.equal((await q(`SELECT count(*)::int AS n FROM ${t}`))[0].n, 0, `${t} vacío`);
    }
    // Ajustes iniciales: la política de acceso (invitaciones encendidas desde la instalación, David, 2026-10-23) y los tres
    // valores CAP-04 (David, 2026-11-27): estados de clientes, transiciones y política de crédito, editables en Configuración.
    assert.deepEqual(await q(`SELECT v.scope,v.payload,v.reason FROM settings_versions v JOIN settings_current c USING (laboratory_id,scope,revision) ORDER BY v.scope`), [
      {scope: 'accesos.politica', payload: {invitar_usuarios: true, verificacion_automatica: false}, reason: 'Valor de la instalación: invitaciones encendidas'},
      {scope: 'calidad.no_conformidades', payload: {exigir_causa: true, retrabajo_regresa_a_estacion: true, materiales_incompletos: 'bloquear'},
        reason: 'Valores iniciales PRO-02 B (David, 2026-10-30); editables en Configuración'},
      {scope: 'clientes.estados', payload: {
        prospecto: {descripcion: 'Sin órdenes aún', bloquea_aprobacion: false},
        activo: {descripcion: 'Operación normal', bloquea_aprobacion: false},
        suspendido: {descripcion: 'Pausa temporal de servicio y facturación', bloquea_aprobacion: true},
        inactivo: {descripcion: 'No recibe nuevas órdenes', bloquea_aprobacion: true}}, reason: 'Valores iniciales CAP-04 (David, 2026-11-27); editables en Configuración'},
      {scope: 'clientes.transiciones', payload: {
        estados_iniciales: ['prospecto', 'activo'],
        transiciones: {prospecto: ['activo', 'inactivo'], activo: ['suspendido', 'inactivo'], suspendido: ['activo', 'inactivo'], inactivo: ['activo']}},
        reason: 'Valores iniciales CAP-04 (David, 2026-11-27); editables en Configuración'},
      {scope: 'finanzas.credito', payload: {dias_credito_default: 30, avisar_tope_credito: true, bloquear_con_vencido: false},
        reason: 'Valores iniciales CAP-04 (David, 2026-11-27); editables en Configuración'},
      {scope: 'laboratorio.calendario', payload: {vigente_desde: '2026-12-01', dias_laborables: [1, 2, 3, 4, 5], dias_no_laborables: [], dias_abiertos_extraordinarios: [],
        horario_inicio: '08:00', horario_fin: '18:30'}, reason: 'Calendario del laboratorio (David, 2026-12-01): lunes a viernes, de 8:00 a 18:30; editable en Configuración'},
      {scope: 'logistica.resguardo', payload: {umbral_horas: 48}, reason: 'Valor de fábrica DV-1201-09 (David, 2026-12-01): 48 horas hábiles; editable en Configuración'}]);
    assert.equal((await q('SELECT count(*)::int AS n FROM settings_versions'))[0].n, 7);
    // Una sola persona: el primer administrador. AUD-121 (078): además, la cuenta «Sistema (planificador)» (users.system_kind), a
    // cuyo nombre corre el planificador; no es una persona: inactiva, sin identidad, sesiones, roles, concesiones ni vínculos.
    assert.equal((await q('SELECT count(*)::int AS n FROM users WHERE system_kind IS NULL'))[0].n, 1);
    assert.deepEqual(await q(`SELECT u.id,u.display_name,u.active,u.system_kind,
        EXISTS(SELECT 1 FROM user_identities i WHERE (i.laboratory_id,i.user_id)=(u.laboratory_id,u.id)) AS identidad,
        EXISTS(SELECT 1 FROM sessions s WHERE (s.laboratory_id,s.user_id)=(u.laboratory_id,u.id)) AS sesiones,
        EXISTS(SELECT 1 FROM user_roles ur WHERE (ur.laboratory_id,ur.user_id)=(u.laboratory_id,u.id)) AS roles,
        EXISTS(SELECT 1 FROM user_grants g WHERE (g.laboratory_id,g.user_id)=(u.laboratory_id,u.id)) AS concesiones,
        EXISTS(SELECT 1 FROM user_dentist_links d WHERE (d.laboratory_id,d.user_id)=(u.laboratory_id,u.id)) AS dentistas
      FROM users u WHERE u.system_kind IS NOT NULL`), [{id: r.usuario_sistema, display_name: USUARIO_SISTEMA.nombre, active: false,
      system_kind: USUARIO_SISTEMA.kind, identidad: false, sesiones: false, roles: false, concesiones: false, dentistas: false}]);
    // El runtime arranca sobre esta base: resuelve el laboratorio con sus propias credenciales y la frontera se cumple.
    const runtime = new pg.Pool({...target.db, max: 1});
    try {
      assert.equal((await resolverLaboratorio(runtime, target)).labId, r.laboratory_id);
      // Captura por rol (215): Administración trae ordenes.crear, así que el administrador captura desde que entra.
      const [{ctx}] = (await runtime.query('SELECT public.capture_ensure_role_reception($1) AS ctx', [r.admin_user_id])).rows;
      assert.match(ctx, /^[0-9a-f-]{36}$/);
      assert.deepEqual(await q(`SELECT c.kind,c.customer_id,c.capture_duty,c.active,array_agg(g.permission ORDER BY g.permission) AS grants
        FROM order_contexts c JOIN order_context_grants g ON (g.laboratory_id,g.context_id)=(c.laboratory_id,c.id) WHERE c.id=$1
        GROUP BY c.kind,c.customer_id,c.capture_duty,c.active`, [ctx]),
        [{kind: 'lab_staff', customer_id: null, capture_duty: 'reception', active: true, grants: ['orders.create', 'orders.read']}]);
    } finally {await runtime.end();}
    const c = await db.connect();
    try {await c.query('BEGIN READ ONLY'); await checkRuntimePrivilegeBoundary(c);} finally {await c.query('ROLLBACK'); c.release();}
  } finally {await db.end();}
  await assert.rejects(instalar(target, {adminNombre: 'Otro', adminSubject: 'sub-2'}), /Ya instalado/);
  // La semilla de ejemplo no agrega datos a un laboratorio instalado (ya tiene usuarios: no lo inicializa de nuevo).
  await seed({...target, labId: r.laboratory_id});
  const db2 = new pg.Pool(ownerDb(target));
  try {
    for (const t of ['catalog_items', 'skus', 'customers']) assert.equal((await db2.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, `${t} sigue vacío`);
  } finally {await db2.end();}
});

test('instalar exige nombre y subject del administrador, y una base migrada', async () => {
  const target = await desechable();
  await assert.rejects(instalar(target, {adminSubject: 'x'}), /--admin-nombre es obligatorio/);
  await assert.rejects(instalar(target, {adminNombre: 'X'}), /--admin-subject es obligatorio/);
  const db = new pg.Pool(ownerDb(target));
  try {assert.equal((await db.query('SELECT count(*)::int AS n FROM laboratory_context')).rows[0].n, 0, 'nada se escribe');} finally {await db.end();}
});

test('vincular-identidad (H-54, AUD-18): reemplaza la cuenta, retira la anterior, cierra sus sesiones y queda en la bitácora', async () => {
  const target = await desechable();
  const r = await instalar(target, {adminNombre: 'Responsable', adminSubject: 'sub-original'});
  const db = new pg.Pool(ownerDb(target));
  try {
    const rev = async () => (await db.query('SELECT auth_revision::int AS n FROM users WHERE id=$1', [r.admin_user_id])).rows[0].n;
    const antes = await rev();
    // Una sesión abierta con la cuenta anterior.
    await db.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES('sesion-anterior',$1,$2,'x',now()+interval '1 hour')",
      [r.laboratory_id, r.admin_user_id]);
    const v = await vincularIdentidad(target, {usuario: r.admin_user_id, subject: 'sub-nueva', motivo: 'La cuenta anterior se comprometió (prueba)'});
    assert.deepEqual([v.retiradas, v.sesiones_revocadas], [1, 1]);
    assert.deepEqual((await db.query('SELECT subject FROM user_identities WHERE user_id=$1 ORDER BY subject', [r.admin_user_id])).rows.map(x => x.subject), ['sub-nueva'],
      'la cuenta anterior ya no abre sesión');
    assert.equal(await rev(), antes + 1);
    assert.equal((await db.query("SELECT revoked FROM sessions WHERE token_hash='sesion-anterior'")).rows[0].revoked, true);
    const [bit] = (await db.query("SELECT actor_id,entity_id,occurred_at IS NOT NULL AS fecha,data FROM audit_entries WHERE action='identidad_reemplazada'")).rows;
    assert.equal(bit.actor_id, r.admin_user_id);
    assert.equal(bit.entity_id, r.admin_user_id);
    assert.equal(bit.fecha, true);
    assert.deepEqual([bit.data.subject_nuevo, bit.data.cuentas_retiradas, bit.data.sesiones_revocadas, bit.data.herramienta, bit.data.motivo],
      ['sub-nueva', ['sub-original'], '1', 'vincular-identidad', 'La cuenta anterior se comprometió (prueba)']);
    assert.match(bit.data.ejecutada_por, /^innovatech_owner \(dueño de la base\)$/);
    await assert.rejects(vincularIdentidad(target, {usuario: r.admin_user_id, subject: 'sub-nueva'}), /ya está vinculada a ese usuario/);
    await assert.rejects(vincularIdentidad(target, {usuario: randomUUID(), subject: 'otra'}), /No existe ese usuario/);
    // La instalación también dejó su rastro.
    assert.equal((await db.query("SELECT count(*)::int n FROM audit_entries WHERE action='laboratorio_instalado' AND actor_id=$1", [r.admin_user_id])).rows[0].n, 1);
  } finally {await db.end();}
});

test('migrar (H-30) asigna al runtime un verificador SCRAM-SHA-256 calculado por el migrador; el runtime entra con su contraseña', async () => {
  const target = await desechable();
  const db = new pg.Pool(ownerDb(target));
  try {
    const p = (await db.query("SELECT rolpassword FROM pg_authid WHERE rolname='innovatech_api'")).rows[0].rolpassword;
    assert.match(p, /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
  } finally {await db.end();}
  const runtime = new pg.Pool({...target.db, max: 1});
  try {assert.equal((await runtime.query('SELECT current_user AS u')).rows[0].u, 'innovatech_api');} finally {await runtime.end();}
});
