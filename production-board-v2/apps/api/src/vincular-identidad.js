import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {cargarConfig, ownerDb} from './config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity} from './database-identity.js';
import {resolverLaboratorio} from './laboratorio.js';

// Recuperar el acceso de una persona (AUD-18; H-54, SEG-08, OPE-16), como dueño de la base: cuando su cuenta del proveedor
// OIDC cambió (o la anterior se comprometió), esta herramienta la REEMPLAZA. En una sola transacción:
//  · retira todas las cuentas anteriores del usuario (dejan de abrir sesión: el callback responde IDENTIDAD_NO_VINCULADA);
//  · vincula la cuenta nueva (issuer configurado + subject);
//  · revoca todas sus sesiones abiertas y sube su revisión de autoridad;
//  · deja una entrada en la bitácora (Configuración › Auditoría) con la fecha, el usuario, la cuenta nueva, las retiradas,
//    las sesiones cerradas, el motivo y quién la ejecutó (el rol de base de datos del dueño).
// No concede permisos: el usuario conserva sus roles. El alta normal de personal es por invitación (Configuración ›
// Usuarios › Invitar usuario).
export async function vincularIdentidad(config, {usuario, subject, motivo = null} = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(usuario ?? '')) throw new Error('--usuario es obligatorio: el id del usuario (uuid).');
  if (!subject?.trim() || subject.length > 255) throw new Error('--subject es obligatorio: el «sub» de la cuenta en el proveedor OIDC.');
  if (motivo !== null && (typeof motivo !== 'string' || !motivo.trim() || motivo.length > 500)) throw new Error('--motivo: de 1 a 500 caracteres.');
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
    const retiradas = (await c.query('DELETE FROM user_identities WHERE laboratory_id=$1 AND user_id=$2 RETURNING issuer,subject', [config.labId, usuario])).rows;
    await c.query('INSERT INTO user_identities(laboratory_id,user_id,issuer,subject) VALUES($1,$2,$3,$4)', [config.labId, usuario, config.issuer, subject.trim()]);
    const rev = (await c.query('UPDATE users SET auth_revision=auth_revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING auth_revision::text AS r', [config.labId, usuario])).rows[0].r;
    const sesiones = (await c.query('UPDATE sessions SET revoked=true WHERE laboratory_id=$1 AND user_id=$2 AND NOT revoked', [config.labId, usuario])).rowCount;
    const dueno = (await c.query('SELECT current_user AS u')).rows[0].u;
    // La bitácora exige un actor del laboratorio: es la persona cuya cuenta se reemplazó; `ejecutada_por` dice quién lo hizo.
    await c.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
      VALUES($1,$2,$3,NULL,'configuracion','usuario',$3,'identidad_reemplazada',$4)`, [config.labId, randomUUID(), usuario, {
      herramienta: 'vincular-identidad', ejecutada_por: `${dueno} (dueño de la base)`, issuer: config.issuer, subject_nuevo: subject.trim(),
      cuentas_retiradas: retiradas.map(r => r.subject), sesiones_revocadas: String(sesiones), auth_revision: rev, motivo: motivo?.trim() ?? null}]);
    await c.query('COMMIT');
    return {user_id: usuario, display_name: u.display_name, retiradas: retiradas.length, sesiones_revocadas: sesiones};
  } catch (e) {
    if (c) await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c?.release();
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const {values} = parseArgs({options: {usuario: {type: 'string'}, subject: {type: 'string'}, motivo: {type: 'string'}}});
  const r = await vincularIdentidad(cargarConfig(), {usuario: values.usuario, subject: values.subject, motivo: values.motivo ?? null});
  console.log(`Cuenta nueva vinculada a ${r.display_name} (${r.user_id}). Cuentas anteriores retiradas: ${r.retiradas}; sesiones cerradas: ${r.sesiones_revocadas}. Queda en Configuración › Auditoría («identidad_reemplazada»).`);
}
