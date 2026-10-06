// Procedimiento F5 (herramienta del operador; ningún código de runtime la importa): concesión MANUAL, INDIVIDUAL y
// REVOCABLE de inventario.resolver con alcance laboratorio, exclusivamente para actores sintéticos propios del ensayo.
// Administra SOLO (inventario.resolver, laboratorio): las concesiones de otros alcances se informan y se preservan.
// Usa la conexión administrativa existente (owner) con consultas parametrizadas y una sola transacción por acción.
//
//   node dev/ensayo-piloto/f5-resolver.mjs <inspeccionar|conceder|revocar> --issuer <url del proveedor> --subject <sub>
//
// Entorno: APP_MODE=local-synthetic y APP_PROFILE del entorno propio (assertAdminTarget lo exige).
// El actor se identifica por su identidad persistida (issuer, subject), NUNCA por el nombre visible.
// No imprime credenciales. Salida: JSON con el estado antes y después y los permisos efectivos (directos y por rol).
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {localConfig,ownerDb} from '../../apps/api/src/config.js';
import {assertAdminTarget} from '../../apps/api/src/database-identity.js';

const PERMISSION='inventario.resolver',SCOPE='laboratorio';
const [action,...rest]=process.argv.slice(2);
const arg=name=>{const i=rest.indexOf('--'+name);return i>=0?rest[i+1]:null;};
const issuer=arg('issuer'),subject=arg('subject');
const fail=(code,msg,extra={})=>{console.log(JSON.stringify({resultado:'rechazado',codigo:code,mensaje:msg,...extra},null,1));process.exit(2);};
if(!['inspeccionar','conceder','revocar'].includes(action)) fail('USO','acción inválida');
if(!issuer||!subject) fail('USO','faltan --issuer y --subject');
if(!/^http:\/\/127\.0\.0\.1:\d+\/realms\/[\w.-]+$/.test(issuer)) fail('ISSUER_NO_LOCAL','solo proveedores OIDC locales del ensayo');

const config=localConfig();assertAdminTarget(config);
const pool=new pg.Pool(ownerDb(config));const c=await pool.connect();

async function effective(userId) {
 const direct=(await c.query('SELECT id,permission,scope,dentist_id FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 ORDER BY permission,scope',[config.labId,userId])).rows;
 const viaRoles=(await c.query(`SELECT r.role_id,p.permission,p.scope,p.dentist_id FROM user_roles r JOIN role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
  WHERE r.laboratory_id=$1 AND r.user_id=$2 ORDER BY p.permission`,[config.labId,userId])).rows;
 const resolver=[...direct.filter(g=>g.permission===PERMISSION).map(g=>({origen:'directo',alcance:g.scope,grant_id:g.id})),
  ...viaRoles.filter(g=>g.permission===PERMISSION).map(g=>({origen:'rol',alcance:g.scope,role_id:g.role_id}))];
 return {directos:direct.map(g=>`${g.permission}:${g.scope}${g.dentist_id?':'+g.dentist_id:''}`),por_rol:viaRoles.map(g=>`${g.permission}:${g.scope}@${g.role_id}`),
  inventario_resolver_efectivo:resolver.some(g=>g.alcance===SCOPE),inventario_resolver:resolver,
  inventario_resolver_laboratorio:resolver.filter(g=>g.alcance===SCOPE),inventario_resolver_otros_alcances:resolver.filter(g=>g.alcance!==SCOPE)};
}
let out;
try {
 await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='15s'");
 // 1. Identidad persistida y vínculo OIDC; el bloqueo de la fila del usuario serializa con los comandos en curso,
 //    que la mantienen FOR SHARE (authFor con lock) hasta su COMMIT.
 const ctx=(await c.query('SELECT id,synthetic FROM laboratory_context')).rows;
 if(ctx.length!==1||ctx[0].id!==config.labId||ctx[0].synthetic!==true) fail('LABORATORIO','laboratorio no configurado o no sintético');
 const found=(await c.query(`SELECT i.laboratory_id,i.user_id,i.issuer,i.subject,u.display_name,u.active FROM user_identities i
  JOIN users u ON (u.laboratory_id,u.id)=(i.laboratory_id,i.user_id) WHERE i.issuer=$1 AND i.subject=$2 FOR UPDATE OF u`,[issuer,subject])).rows;
 if(found.length!==1) fail('IDENTIDAD','no existe exactamente una identidad persistida para (issuer, subject)');
 const actor=found[0];
 // 2. Laboratorio y estado activo; salvaguarda adicional de actor sintético (no sustituye a la identidad).
 if(actor.laboratory_id!==config.labId) fail('LABORATORIO','la identidad pertenece a otro laboratorio');
 if(!actor.active) fail('INACTIVO','el actor está inactivo');
 if(!/SINT[ÉE]TIC/i.test(actor.display_name)) fail('NO_SINTETICO','el actor no está marcado como sintético');
 // 3. Permisos efectivos ANTES de actuar.
 const before=await effective(actor.user_id);
 const byRole=before.inventario_resolver_laboratorio.filter(g=>g.origen==='rol');
 if(action==='conceder') {
  if(byRole.length) fail('POR_ROL','el permiso ya se concede por rol; una concesión directa no sería revocable de forma individual',{antes:before});
  if(!before.inventario_resolver.some(g=>g.origen==='directo'&&g.alcance===SCOPE))
   await c.query('INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),config.labId,actor.user_id,PERMISSION,SCOPE]);
 }
 if(action==='revocar') {
  await c.query('DELETE FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission=$3 AND scope=$4',[config.labId,actor.user_id,PERMISSION,SCOPE]);
 }
 const inside=await effective(actor.user_id);
 if(action==='conceder'&&!inside.inventario_resolver_efectivo) {await c.query('ROLLBACK');fail('VERIFICACION','la concesión no quedó efectiva');}
 if(action==='revocar'&&inside.inventario_resolver_laboratorio.length) {await c.query('ROLLBACK');fail('REVOCACION_NO_EFECTIVA','un rol sigue concediendo el permiso con alcance laboratorio',{despues:inside});}
 await c.query(action==='inspeccionar'?'ROLLBACK':'COMMIT');
 // 4. Verificación desde una conexión NUEVA, fuera de la transacción.
 const v=await pool.connect();
 let after;
 try {const r=(await v.query(`SELECT count(*) FILTER (WHERE g.scope='laboratorio')::int directo_lab,count(*) FILTER (WHERE g.scope<>'laboratorio')::int directo_otros_alcances,
  (SELECT count(*)::int FROM user_roles r JOIN role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id) WHERE r.laboratory_id=$1 AND r.user_id=$2 AND p.permission=$3 AND p.scope=$4) por_rol
  FROM user_grants g WHERE g.laboratory_id=$1 AND g.user_id=$2 AND g.permission=$3`,[config.labId,actor.user_id,PERMISSION,SCOPE])).rows[0];after=r;} finally {v.release();}
 const ok=action==='inspeccionar'||(action==='conceder'?after.directo_lab===1&&after.por_rol===0:after.directo_lab===0&&after.por_rol===0);
 out={resultado:ok?'correcto':'incoherente',accion:action,actor:{user_id:actor.user_id,issuer:actor.issuer,subject:actor.subject,nombre:actor.display_name,activo:actor.active,laboratorio:actor.laboratory_id},
  antes:before,verificacion_otra_conexion:after,base:config.db.database,puerto:config.db.port};
 if(!ok) process.exitCode=3;
} catch(e) {await c.query('ROLLBACK').catch(()=>{});out={resultado:'error',codigo:e.code??null,mensaje:e.message};process.exitCode=1;}
finally {c.release();await pool.end();}
console.log(JSON.stringify(out,null,1));
