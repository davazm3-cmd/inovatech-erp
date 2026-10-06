import pg from 'pg';
import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {cargarConfig, ownerDb} from './config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity} from './database-identity.js';
import {resolverLaboratorio} from './laboratorio.js';

// Vincula una cuenta del proveedor OIDC configurado (issuer + subject) a un usuario existente, como dueño de la base. Sirve
// para recuperar el acceso de un administrador cuando cambia su cuenta en el proveedor; el alta normal de usuarios es por
// Configuración › Usuarios. No concede permisos: el usuario conserva sus roles. Sube su revisión de autoridad, así que sus
// sesiones abiertas se vuelven a validar.
export async function vincularIdentidad(config, {usuario, subject} = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(usuario ?? '')) throw new Error('--usuario es obligatorio: el id del usuario (uuid).');
  if (!subject?.trim() || subject.length > 255) throw new Error('--subject es obligatorio: el «sub» de la cuenta en el proveedor OIDC.');
  assertAdminTarget(config);
  const pool = new pg.Pool(ownerDb(config));
  let c;
  try {
    c = await pool.connect();
    await c.query('BEGIN');
    await checkDatabaseIdentity(c, config, await readMigrations());
    config = await resolverLaboratorio(c, config);
    const u = (await c.query('SELECT display_name,active FROM users WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, usuario])).rows[0];
    if (!u) throw new Error('No existe ese usuario en el laboratorio.');
    if (!u.active) throw new Error('El usuario está inactivo: reactívelo en Configuración antes de vincularle una cuenta.');
    const otro = (await c.query('SELECT user_id FROM user_identities WHERE issuer=$1 AND subject=$2', [config.issuer, subject.trim()])).rows[0];
    if (otro) throw new Error(otro.user_id === usuario ? 'La cuenta ya está vinculada a ese usuario.' : 'La cuenta ya está vinculada a otro usuario.');
    await c.query('INSERT INTO user_identities(laboratory_id,user_id,issuer,subject) VALUES($1,$2,$3,$4)', [config.labId, usuario, config.issuer, subject.trim()]);
    await c.query('UPDATE users SET auth_revision=auth_revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, usuario]);
    await c.query('COMMIT');
    return {user_id: usuario, display_name: u.display_name};
  } catch (e) {
    if (c) await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c?.release();
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const {values} = parseArgs({options: {usuario: {type: 'string'}, subject: {type: 'string'}}});
  const r = await vincularIdentidad(cargarConfig(), {usuario: values.usuario, subject: values.subject});
  console.log(`Cuenta vinculada a ${r.display_name} (${r.user_id}).`);
}
