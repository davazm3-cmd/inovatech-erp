import pg from 'pg';
import {createHash, createHmac, pbkdf2Sync, randomBytes, randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {cargarConfig, ownerDb} from './config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity, initializeIdentity, checkRuntimePrivilegeBoundary} from './database-identity.js';
import {resolverLaboratorio} from './laboratorio.js';
import {crearReglasDeFabrica} from './avisos-catalogo.js';
import {USUARIO_SISTEMA, asegurarUsuarioSistema} from './usuario-sistema.js';
import {crearTerminacionesDeFabrica,completarTerminacionesDeFabrica254} from './terminaciones-fabrica.js';
import {crearZonasDeFabrica} from './zonas-fabrica.js';
import {crearLineasDeFabrica} from './lineas-fabrica.js';

// Verificador SCRAM-SHA-256 de PostgreSQL (RFC 5802 / RFC 7677), calculado aquí con node:crypto (H-30, OPE-06): la
// contraseña del runtime nunca viaja ni queda en el texto de una sentencia (que la base puede registrar con
// log_statement o al fallar); solo viaja el verificador, como hace `\password` de psql. Formato que acepta ALTER ROLE:
// SCRAM-SHA-256$<iteraciones>:<sal>$<StoredKey>:<ServerKey>, en base64.
// PostgreSQL aplica SASLprep a la contraseña; para ASCII imprimible es la identidad. Para no calcular un verificador que
// la base no reconozca, se exige ASCII imprimible (las contraseñas generadas lo son).
export function verificadorScram(password, {iteraciones = 4096, sal = randomBytes(16)} = {}) {
  if (typeof password !== 'string' || !/^[\x20-\x7e]{1,500}$/.test(password)) {
    throw new Error('La contraseña del runtime (DB_PASSWORD) debe usar solo caracteres ASCII imprimibles (sin acentos ni ñ).');
  }
  const salted = pbkdf2Sync(Buffer.from(password, 'utf8'), sal, iteraciones, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();
  return `SCRAM-SHA-256$${iteraciones}:${sal.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

// AUD-64 (David, 2026-10-07): cada actualización crea las reglas de aviso que falten según el catálogo (avisos-catalogo.js), con el
// comportamiento de fábrica (panel encendido, correo apagado y la audiencia de fábrica), y nunca toca las que ya existen, las haya
// ajustado o no el laboratorio (ON CONFLICT DO NOTHING). Es parte del paso de actualizar que corre el dueño: va en la transacción
// del migrador, después de aplicar las migraciones, y no depende de la semilla. Así una instalación anterior, o una que se
// actualiza después de que el código agrega un tipo de aviso, recibe sus reglas. Una base sin laboratorio (recién creada) no tiene
// a quién dárselas: las crean npm run instalar o la semilla. Es idempotente: con todas las reglas, no escribe nada.
// Si crea alguna, lo deja en la bitácora («reglas_aviso_creadas», con los tipos). La bitácora exige un actor del laboratorio: es el
// primer administrador (el de «laboratorio_instalado»; en una base de desarrollo sembrada, quien tiene la concesión directa de
// administrar accesos) y `ejecutada_por` dice qué rol de la base la corrió, como en instalar. Devuelve los tipos creados.
async function completarReglasDeAviso(client, config) {
  if (!(await client.query('SELECT 1 FROM laboratory_context')).rowCount) return [];
  const {labId} = await resolverLaboratorio(client, config);
  const tipos = await crearReglasDeFabrica(client, labId);
  if (!tipos.length) return tipos;
  const actor = await actorDeLaActualizacion(client, labId, `AUD-64: faltan ${tipos.length} regla(s) de aviso`);
  await client.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
    VALUES($1,$2,$3,NULL,'configuracion','regla_aviso',NULL,'reglas_aviso_creadas',$4)`, [labId, randomUUID(), actor, {
    herramienta: 'migrar', ejecutada_por: await dueno(client), entorno: config.environment, reglas_aviso: String(tipos.length), tipos}]);
  return tipos;
}

// A quién atribuye la bitácora lo que crea una actualización: el primer administrador (el de «laboratorio_instalado»; en una base de
// desarrollo sembrada, quien tiene la concesión directa de administrar accesos). Sin ninguno, no se actualiza.
async function actorDeLaActualizacion(client, labId, que) {
  const actor = (await client.query(`SELECT coalesce(
      (SELECT a.actor_id FROM audit_entries a WHERE a.laboratory_id=$1 AND a.action='laboratorio_instalado' ORDER BY a.occurred_at,a.id LIMIT 1),
      (SELECT g.user_id FROM user_grants g JOIN users u ON (u.laboratory_id,u.id)=(g.laboratory_id,g.user_id)
        WHERE g.laboratory_id=$1 AND g.permission='configuracion.usuarios' AND g.scope='laboratorio' ORDER BY u.active DESC,g.user_id LIMIT 1)) AS id`,
  [labId])).rows[0].id;
  if (!actor) {
    throw new Error(`${que} y la bitácora no tiene a quién atribuirlas (ni el administrador de la instalación ni`
      + ' quien administra accesos): no se actualiza. Revisa los usuarios del laboratorio y vuelve a migrar.');
  }
  return actor;
}
const dueno = async client => `${(await client.query('SELECT current_user AS u')).rows[0].u} (dueño de la base)`;

// AUD-121 (David, 2026-10-08; 078): en una instalación existente, cada actualización crea la cuenta «Sistema (planificador)» si
// falta (usuario-sistema.js), como las reglas de aviso de AUD-64: en la transacción del migrador, después de las migraciones; una
// base sin laboratorio no la necesita (la crean npm run instalar o la semilla). Idempotente. Si la crea, lo deja en la bitácora
// («usuario_sistema_creado»), atribuido como las reglas. Devuelve su id si la creó; si no, null.
async function completarUsuarioSistema(client, config) {
  if (!(await client.query('SELECT 1 FROM laboratory_context')).rowCount) return null;
  const {labId} = await resolverLaboratorio(client, config);
  const sistema = await asegurarUsuarioSistema(client, labId);
  if (!sistema.creada) return null;
  const actor = await actorDeLaActualizacion(client, labId, 'AUD-121: falta la cuenta «Sistema (planificador)»');
  await client.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
    VALUES($1,$2,$3,NULL,'configuracion','usuario',$4,'usuario_sistema_creado',$5)`, [labId, randomUUID(), actor, sistema.id, {
    herramienta: 'migrar', ejecutada_por: await dueno(client), entorno: config.environment, usuario: USUARIO_SISTEMA.nombre}]);
  return sistema.id;
}

// 219 (David, 2026-10-30): una instalación existente recibe las terminaciones cervicales de fábrica si su catálogo no tiene
// ninguna (terminaciones-fabrica.js), como las reglas de AUD-64; si ya las tenía, recibe las nuevas de la 254 y su orden.
// Lo que crea o reordena queda en la bitácora («catalogo_alta»).
async function completarTerminaciones(client, config) {
  if (!(await client.query('SELECT 1 FROM laboratory_context')).rowCount) return 0;
  const {labId} = await resolverLaboratorio(client, config);
  const creadas = await crearTerminacionesDeFabrica(client, labId);
  if (!creadas) {
    // 254 (David, 2026-12-06): la que ya las tenía recibe las nuevas de fábrica y el orden nuevo del menú.
    const {altas, reordenadas} = await completarTerminacionesDeFabrica254(client, labId);
    if (!altas && !reordenadas) return 0;
    const actor = await actorDeLaActualizacion(client, labId, '254: terminaciones cervicales de fábrica nuevas y su orden');
    await client.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
      VALUES($1,$2,$3,NULL,'configuracion','catalogo',NULL,'catalogo_alta',$4)`, [labId, randomUUID(), actor, {
      herramienta: 'migrar', ejecutada_por: await dueno(client), entorno: config.environment, catalogo: 'terminaciones_cervicales', altas: String(altas), reordenadas: String(reordenadas)}]);
    return altas + reordenadas;
  }
  const actor = await actorDeLaActualizacion(client, labId, '219: faltan las terminaciones cervicales de fábrica');
  await client.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
    VALUES($1,$2,$3,NULL,'configuracion','catalogo',NULL,'catalogo_alta',$4)`, [labId, randomUUID(), actor, {
    herramienta: 'migrar', ejecutada_por: await dueno(client), entorno: config.environment, catalogo: 'terminaciones_cervicales', altas: String(creadas)}]);
  return creadas;
}

// ESC-C4 (David, 2026-11-19): una instalación existente recibe las zonas de reparto del laboratorio (color y días) si su
// catálogo «zonas» no tiene ninguna (zonas-fabrica.js), como las terminaciones. Si las crea, lo deja en la bitácora.
async function completarZonas(client, config) {
  if (!(await client.query('SELECT 1 FROM laboratory_context')).rowCount) return 0;
  const {labId} = await resolverLaboratorio(client, config);
  const creadas = await crearZonasDeFabrica(client, labId);
  if (!creadas) return 0;
  const actor = await actorDeLaActualizacion(client, labId, 'ESC-C4: faltan las zonas de reparto del laboratorio');
  await client.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
    VALUES($1,$2,$3,NULL,'configuracion','catalogo',NULL,'catalogo_alta',$4)`, [labId, randomUUID(), actor, {
    herramienta: 'migrar', ejecutada_por: await dueno(client), entorno: config.environment, catalogo: 'zonas', altas: String(creadas)}]);
  return creadas;
}

// PRO-04 (David, 2026-11-27) y Modelos (275; David, 2026-12-18): una instalación existente recibe las líneas «Barras» y «Modelos»
// si no tiene ninguna con ese código (lineas-fabrica.js), como las zonas. Cada una que crea queda en la bitácora.
async function completarLineasFabrica(client, config) {
  if (!(await client.query('SELECT 1 FROM laboratory_context')).rowCount) return [];
  const {labId} = await resolverLaboratorio(client, config);
  const creadas = await crearLineasDeFabrica(client, labId);
  if (!creadas.length) return [];
  const actor = await actorDeLaActualizacion(client, labId, 'PRO-04 y 275: faltan líneas de producción de fábrica');
  for (const linea of creadas) {
    await client.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
      VALUES($1,$2,$3,NULL,'produccion','linea',NULL,'linea_creada',$4)`, [labId, randomUUID(), actor, {
      herramienta: 'migrar', ejecutada_por: await dueno(client), entorno: config.environment, ...linea}]);
  }
  return creadas;
}

// Un solo migrador a la vez por CLÚSTER: el bloqueo consultivo 7130301 es por base, pero `innovatech_api` es un rol del
// clúster; dos `migrar` simultáneos (en dos bases del mismo clúster) chocan al cambiar su contraseña con «tuple
// concurrently updated» y el que pierde se revierte entero. Basta con volver a ejecutarlo.
export async function migrate(config = cargarConfig()) {
  assertAdminTarget(config);
  const migrations = await readMigrations();
  // Antes de conectar: un verificador imposible no debe dejar migraciones a medias.
  const verificador = verificadorScram(config.db.password);
  // Las reconstrucciones de una migración pueden recorrer el año completo.
  // El límite de 10 s pertenece a las peticiones de la API, no a la instalación.
  const pool = new pg.Pool({...ownerDb(config), statement_timeout: 120_000});
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(7130301)');
    const identity = await checkDatabaseIdentity(client, config, migrations, {allowEmpty: true});
    await checkRuntimePrivilegeBoundary(client);
    if (identity.fresh) await initializeIdentity(client, config);
    for (const migration of migrations.slice(identity.applied)) {
      await client.query(migration.sql);
      await client.query('INSERT INTO public.schema_migrations(name,sha256) VALUES($1,$2)',
        [migration.name, migration.sha256]);
      console.log(`Aplicada ${migration.name}`);
    }
    // The applied history must match the explicit runtime privilege contract before it is committed.
    await checkRuntimePrivilegeBoundary(client);
    // AUD-64: las reglas de aviso de fábrica que falten, en esta misma transacción (completarReglasDeAviso).
    const reglas = await completarReglasDeAviso(client, config);
    if (reglas.length) console.log(`Reglas de aviso de fábrica creadas (AUD-64): ${reglas.length} (${reglas.join(', ')}). Quedan en la bitácora («reglas_aviso_creadas»).`);
    // AUD-121: la cuenta del sistema a cuyo nombre corre el planificador, si falta (completarUsuarioSistema).
    if (await completarUsuarioSistema(client, config)) console.log(`Cuenta «${USUARIO_SISTEMA.nombre}» creada (AUD-121). Queda en la bitácora («usuario_sistema_creado»).`);
    const terminaciones = await completarTerminaciones(client, config);
    if (terminaciones) console.log(`Terminaciones cervicales de fábrica creadas o reordenadas (219/254): ${terminaciones}. Quedan en la bitácora («catalogo_alta»).`);
    const zonas = await completarZonas(client, config);
    if (zonas) console.log(`Zonas de reparto del laboratorio creadas (ESC-C4): ${zonas}. Quedan en la bitácora («catalogo_alta»).`);
    for (const linea of await completarLineasFabrica(client, config)) console.log(`Línea de producción «${linea.label}» creada, sin rutas. Queda en la bitácora («linea_creada»).`);
    // Contraseña del runtime: la de la configuración (en producción, DB_PASSWORD), como verificador SCRAM. Nunca vive en una
    // migración ni en el texto de la sentencia.
    const sql = (await client.query("SELECT format('ALTER ROLE innovatech_api PASSWORD %L', $1::text) AS q", [verificador])).rows[0].q;
    await client.query(sql);
    await client.query('COMMIT');
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    throw error;
  } finally {
    client?.release();
    await pool.end();
  }
}

// Desde la línea de comandos (el arnés de pruebas y `npm run migrar`): si otro migrador del mismo clúster cambió el rol a la vez
// («tuple concurrently updated», XX000), esta transacción ya se revirtió entera; se reintenta unas veces con espera creciente.
export async function migrarConReintento(config = cargarConfig(), {intentos = 5, espera = ms => new Promise(r => setTimeout(r, ms)), ejecutar = migrate} = {}) {
  for (let intento = 1; ; intento++) {
    try {
      return await ejecutar(config);
    } catch (error) {
      const choque = error?.code === 'XX000' && /tuple concurrently updated/.test(String(error.message));
      if (!choque || intento >= intentos) throw error;
      console.error(`Otro migrador cambió el rol innovatech_api a la vez (intento ${intento} de ${intentos}); se reintenta.`);
      await espera(300 * intento);
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await migrarConReintento();
