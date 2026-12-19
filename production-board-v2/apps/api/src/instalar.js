import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {cargarConfig, ownerDb} from './config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity, checkRuntimePrivilegeBoundary} from './database-identity.js';
import {ROLES, permisosAdministracion, permisosDeRol} from './roles-propuestos.js';
import {crearReglasDeFabrica} from './avisos-catalogo.js';
import {asegurarUsuarioSistema} from './usuario-sistema.js';
import {crearTerminacionesDeFabrica} from './terminaciones-fabrica.js';
import {crearZonasDeFabrica} from './zonas-fabrica.js';
import {AJUSTES_DE_FABRICA, motivoDeFabrica, validarAjustesDeFabrica} from './ajustes-fabrica.js';
import {crearLineasDeFabrica} from './lineas-fabrica.js';

// Instalación de un laboratorio real (o de uno de desarrollo sin datos de ejemplo), como dueño y en una sola transacción,
// sobre una base ya migrada (npm run erp:migrate o su equivalente en producción). Una sola vez: si ya hay laboratorio, se
// niega. Crea solo lo estructural; ningún dato que solo da el laboratorio (catálogo, precios, clientes, recetas, ajustes):
//  · el laboratorio (id nuevo, entorno de APP_ENV);
//  · «Administración del laboratorio» y los 10 roles PROPUESTOS, rotulados «· propuesta» para que el laboratorio los ajuste;
//  · el primer administrador, con su identidad del proveedor OIDC configurado (issuer + subject), el rol de Administración,
//    la concesión directa de administrar accesos y su contexto interno para delegar pagos manuales;
//  · el almacén predeterminado, «Bodega» (INV-01: el laboratorio guarda el material en una sola bodega; David, 2026-11-19;
//    renombrable), y el modo de incorporación inicial (orden completa);
//  · AUD-47 (David, 2026-10-07): una regla por cada tipo de aviso que emite el código (avisos-catalogo.js), con el comportamiento
//    de hoy: panel encendido, correo apagado y la audiencia de fábrica. No es un dato del laboratorio: solo hace visible y
//    ajustable en Configuración › Avisos lo que ya pasa;
//  · 219/254 (David, 2026-10-30 y 2026-12-06): las terminaciones cervicales de fábrica (terminaciones-fabrica.js), editables;
//  · ESC-C4 (David, 2026-11-19): las zonas de reparto del laboratorio con su color y sus días (zonas-fabrica.js), editables;
//  · CAP-04 (David, 2026-11-27): estados de clientes, sus transiciones y la política de crédito con sus valores iniciales
//    (ajustes-fabrica.js), editables en Configuración;
//  · PRO-04 (David, 2026-11-27) y 275 (David, 2026-12-18): las líneas de producción «Barras» y «Modelos» (lineas-fabrica.js),
//    sin rutas, editables;
//  · AUD-121 (David, 2026-10-08): la cuenta «Sistema (planificador)», a cuyo nombre corre el planificador; no inicia sesión ni
//    tiene roles, y no aparece en Usuarios ni en los selectores de personas (usuario-sistema.js, 078);
//  · su entrada en la bitácora («laboratorio_instalado»).
// El resto del personal se da de alta por invitación desde Configuración › Usuarios (AUD-18, 057): ninguna herramienta del
// dueño crea usuarios.
export async function instalar(config, {adminNombre, adminSubject, adminCorreo = null} = {}) {
  if (!adminNombre?.trim() || adminNombre.trim().length > 120) throw new Error('--admin-nombre es obligatorio (1 a 120 caracteres).');
  if (!adminSubject?.trim() || adminSubject.length > 255) throw new Error('--admin-subject es obligatorio: el «sub» de la cuenta en el proveedor OIDC.');
  assertAdminTarget(config);
  const pool = new pg.Pool(ownerDb(config));
  let c;
  try {
    c = await pool.connect();
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(7130301)');
    const migrations = await readMigrations();
    const identity = await checkDatabaseIdentity(c, config, migrations);
    if (identity.applied !== migrations.length) throw new Error('HISTORIAL_INCOMPATIBLE: aplica todas las migraciones antes de instalar.');
    await checkRuntimePrivilegeBoundary(c);
    if ((await c.query('SELECT 1 FROM laboratory_context')).rowCount) throw new Error('Ya instalado: la base ya tiene laboratorio.');
    const lab = randomUUID();
    await c.query('INSERT INTO laboratory_context(id,environment) VALUES($1,$2)', [lab, config.environment]);

    const roles = {};
    const todos = await permisosAdministracion(c);
    for (const [key, rol] of Object.entries(ROLES)) {
      roles[key] = randomUUID();
      const label = key === 'administracion' ? rol.label : `${rol.label} · propuesta`;
      await c.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, roles[key], label]);
      for (const p of permisosDeRol(rol, todos)) {
        await c.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)",
          [randomUUID(), lab, roles[key], p]);
      }
    }

    const admin = randomUUID();
    await c.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, admin, adminNombre.trim()]);
    await c.query('INSERT INTO user_identities(laboratory_id,user_id,issuer,subject) VALUES($1,$2,$3,$4)', [lab, admin, config.issuer, adminSubject.trim()]);
    await c.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, admin, roles.administracion]);
    await c.query('INSERT INTO user_profiles(laboratory_id,user_id,position,contact_email) VALUES($1,$2,$3,$4)', [lab, admin, ROLES.administracion.label, adminCorreo]);
    // Administrar accesos es protegido: solo el dueño de la base lo concede (directo, nunca por rol).
    await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,'configuracion.usuarios','laboratorio',NULL)",
      [randomUUID(), lab, admin]);
    // Contexto interno de pagos manuales (ACC-04): Administración delega en Finanzas.
    const ctx = randomUUID();
    await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind) VALUES($1,$2,$3,'lab_admin')", [lab, ctx, admin]);
    for (const p of ['orders.read', 'payments.manual.delegate', 'payments.manual.record']) {
      await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab, ctx, p]);
    }
    await c.query('INSERT INTO manual_payment_grant_state(laboratory_id,context_id,revision) VALUES($1,$2,1)', [lab, ctx]);
    // Invitaciones encendidas desde la instalación (David, 2026-10-23): Administración invita sin pasar antes por la
    // Política de acceso. La captura del administrador nace de su rol (215) al entrar.
    const opPolitica = randomUUID();
    await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)
      VALUES($1,$2,$3,'guardarConfiguracion',$4,'confirmed',200,$5)`, [lab, admin, opPolitica, `instalar-${opPolitica}`, {operation_id: opPolitica}]);
    await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,1,$3,$4,$5,$6)',
      [lab, 'accesos.politica', {invitar_usuarios: true, verificacion_automatica: false}, admin, opPolitica, 'Valor de la instalación: invitaciones encendidas']);
    await c.query("INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,'accesos.politica',1)", [lab]);
    // CAP-04: valores iniciales de estados de clientes, transiciones y crédito (ajustes-fabrica.js), cada uno en su revisión 1.
    validarAjustesDeFabrica();
    for (const [scope, payload] of Object.entries(AJUSTES_DE_FABRICA)) {
      const op = randomUUID();
      await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)
        VALUES($1,$2,$3,'guardarConfiguracion',$4,'confirmed',200,$5)`, [lab, admin, op, `instalar-${op}`, {operation_id: op}]);
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,1,$3,$4,$5,$6)',
        [lab, scope, payload, admin, op, motivoDeFabrica(scope)]);
      await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,1)', [lab, scope]);
    }

    const almacen = randomUUID();
    await c.query("INSERT INTO warehouses(laboratory_id,id,code,display_name,is_default) VALUES($1,$2,'ALMACEN-PRINCIPAL','Bodega',true)", [lab, almacen]);
    await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason) VALUES($1,1,'orden_completa',$2)",
      [lab, 'Valor inicial de la instalación; el laboratorio lo cambia en Configuración']);
    await c.query('INSERT INTO incorporation_config VALUES($1,1)', [lab]);
    // AUD-121 (David, 2026-10-08; 078): la cuenta «Sistema (planificador)», sin inicio de sesión ni roles (usuario-sistema.js).
    const sistema = (await asegurarUsuarioSistema(c, lab)).id;
    // AUD-47: reglas de aviso de fábrica (las mismas que crean las semillas de desarrollo, sin la preferencia de correo de ejemplo).
    // crearReglasDeFabrica devuelve los tipos creados (AUD-64 los anota al actualizar); aquí basta cuántas.
    const reglasAviso = (await crearReglasDeFabrica(c, lab)).length;
    // 219/254: terminaciones cervicales de fábrica (terminaciones-fabrica.js; David, 2026-10-30 y 2026-12-06), editables en Configuración.
    const terminaciones = await crearTerminacionesDeFabrica(c, lab);
    // ESC-C4: zonas de reparto del laboratorio (color y días de su calendario), editables en Configuración.
    const zonas = await crearZonasDeFabrica(c, lab);
    // PRO-04 y 275: las líneas «Barras» y «Modelos», sin rutas (lineas-fabrica.js).
    const lineas = (await crearLineasDeFabrica(c, lab)).length;
    // Rastro de la instalación (OPE-16): la bitácora exige un actor del laboratorio; es el primer administrador, y
    // `ejecutada_por` dice qué rol de la base la corrió.
    const dueno = (await c.query('SELECT current_user AS u')).rows[0].u;
    await c.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
      VALUES($1,$2,$3,NULL,'configuracion','laboratorio',$1,'laboratorio_instalado',$4)`, [lab, randomUUID(), admin, {
      herramienta: 'instalar', ejecutada_por: `${dueno} (dueño de la base)`, entorno: config.environment, issuer: config.issuer,
      subject_administrador: adminSubject.trim(), roles: String(Object.keys(roles).length), reglas_aviso: String(reglasAviso), terminaciones_cervicales: String(terminaciones), zonas_reparto: String(zonas), lineas_produccion: String(lineas), usuario_sistema: sistema}]);
    await checkRuntimePrivilegeBoundary(c);
    await c.query('COMMIT');
    return {laboratory_id: lab, admin_user_id: admin, warehouse_id: almacen, roles: Object.keys(roles).length, reglas_aviso: reglasAviso, usuario_sistema: sistema};
  } catch (e) {
    if (c) await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c?.release();
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const {values} = parseArgs({options: {'admin-nombre': {type: 'string'}, 'admin-subject': {type: 'string'}, 'admin-correo': {type: 'string'}}});
  const r = await instalar(cargarConfig(), {adminNombre: values['admin-nombre'], adminSubject: values['admin-subject'], adminCorreo: values['admin-correo'] ?? null});
  console.log(`Laboratorio instalado (${r.laboratory_id}): ${r.roles} roles (9 propuestos), administrador ${r.admin_user_id}, almacén predeterminado ${r.warehouse_id},`
    + ` ${r.reglas_aviso} reglas de aviso de fábrica (Configuración › Avisos).`);
  console.log('Siguiente: el administrador entra con su cuenta y completa Configuración (laboratorio, catálogo, clientes).');
  console.log('Alta del personal: Configuración › Usuarios › «Invitar usuario», con sus roles (un rol que crea órdenes captura para cualquier cliente).');
  console.log('El sistema muestra una sola vez un enlace de un solo uso (vence en 72 h) que Administración entrega a mano; la persona lo abre, entra con su cuenta o la crea ahí, y queda vinculada.');
}
