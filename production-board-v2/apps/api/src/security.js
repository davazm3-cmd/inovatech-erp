import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
export const digest = value => createHash('sha256').update(value).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');
export class ApiError extends Error {
 constructor(status,code,message=code) {super(message);this.status=status;this.code=code;}
}
export function equalSecret(a,b) {
 if(typeof a!=='string'||typeof b!=='string') return false;
 const left=Buffer.from(a),right=Buffer.from(b);
 return left.length===right.length && timingSafeEqual(left,right);
}

// Sesión vigente (s, de su usuario u): la misma condición para autenticar y para refrescar last_seen_at. La sesión no vence
// por tiempo ni por inactividad (David, 2026-10-21, punto 1 de CAPTURA-DECISIONES-CIERRE); la cortan cerrar sesión
// (revoked), suspender o dar de baja (revoked/u.active) y, por contexto, la revocación del contexto en cada petición.
// expires_at se conserva en la condición: las sesiones nuevas lo guardan como 'infinity'.
const SESION_VIGENTE=`s.token_hash=$1 AND s.laboratory_id=$2 AND NOT s.revoked AND u.active AND s.expires_at>now()`;
export async function authFor(c, config, token, lock=false) {
 if(!token) throw new ApiError(401,'SESION_REQUERIDA');
 // Share locks on the actual authorization rows prevent revocation racing a write.
 const session=(await c.query(`SELECT s.*,u.display_name,u.auth_revision FROM sessions s JOIN users u
 ON (u.laboratory_id,u.id)=(s.laboratory_id,s.user_id)
 WHERE ${SESION_VIGENTE} ${lock?'FOR SHARE OF s,u':''}`,[digest(token),config.labId])).rows[0];
 if(!session) throw new ApiError(401,'SESION_REQUERIDA');
 const args=[config.labId,session.user_id];
 const grants=(await c.query(`SELECT permission,scope,dentist_id FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,args)).rows;
 const memberships=(await c.query(`SELECT role_id FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,args)).rows;
 if(memberships.length) grants.push(...(await c.query(`SELECT permission,scope,dentist_id FROM role_permissions WHERE laboratory_id=$1 AND role_id=ANY($2::uuid[]) ${lock?'FOR SHARE':''}`,[config.labId,memberships.map(r=>r.role_id)])).rows);
 const links=(await c.query(`SELECT dentist_id FROM user_dentist_links WHERE laboratory_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,args)).rows.map(r=>r.dentist_id);
 return {...session,grants,links};
}
// Refresco de last_seen_at de una sesión (gancho onRequest): en UNA sentencia valida la sesión con la misma condición que
// authFor y solo entonces mueve last_seen_at; sin sesión vigente, 401. Antes el gancho llamaba a authFor por el pool (cinco
// consultas, cada una con su propia toma de conexión) y después al UPDATE: siete tomas por petición, más la de la ruta. Con
// el pool lleno (volumen en CI, 2026-10-09) cada toma vuelve a la cola; los permisos los calcula la ruta en su transacción.
// Devuelve el usuario de la sesión refrescada (A3: el registro de cada petición lo lleva).
export async function refrescarSesion(c, config, token) {
 if(!token) throw new ApiError(401,'SESION_REQUERIDA');
 const r=await c.query(`UPDATE sessions s SET last_seen_at=now() FROM users u WHERE (u.laboratory_id,u.id)=(s.laboratory_id,s.user_id)
 AND ${SESION_VIGENTE} RETURNING s.user_id`,[digest(token),config.labId]);
 if(!r.rowCount) throw new ApiError(401,'SESION_REQUERIDA');
 return r.rows[0].user_id;
}
export function has(auth, permission) {return auth.grants.some(g=>g.permission===permission);}
export function allowed(auth,permission,dentist) {
 return auth.grants.some(g=>g.permission===permission && (g.scope==='laboratorio' || g.scope==='dentista' && g.dentist_id===dentist || g.scope==='solicitante_vinculado' && auth.links.includes(dentist)));
}
export function requirePermission(auth,permission) {if(!has(auth,permission)) throw new ApiError(403,'NO_AUTORIZADO');}
export function csrf(req,auth,config) {
 if(req.headers.origin!==config.origin || !equalSecret(req.headers['x-csrf-token'],auth.csrf_token)) throw new ApiError(403,'CSRF_INVALIDO');
}
export function readScope(auth,permission) {
 return {all:auth.grants.some(g=>g.permission===permission&&g.scope==='laboratorio'),
 dentists:[...new Set(auth.grants.filter(g=>g.permission===permission).flatMap(g=>g.scope==='dentista'?[g.dentist_id]:g.scope==='solicitante_vinculado'?auth.links:[]))]};
}
