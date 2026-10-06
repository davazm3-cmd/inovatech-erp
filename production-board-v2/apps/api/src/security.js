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
export async function authFor(c, config, token, lock=false) {
 if(!token) throw new ApiError(401,'SESION_REQUERIDA');
 // Share locks on the actual authorization rows prevent revocation racing a write.
 const session=(await c.query(`SELECT s.*,u.display_name,u.auth_revision FROM sessions s JOIN users u
 ON (u.laboratory_id,u.id)=(s.laboratory_id,s.user_id)
 WHERE s.token_hash=$1 AND s.laboratory_id=$2 AND NOT s.revoked AND u.active
 AND s.expires_at>now() AND s.last_seen_at>now()-interval '30 minutes' ${lock?'FOR SHARE OF s,u':''}`,[digest(token),config.labId])).rows[0];
 if(!session) throw new ApiError(401,'SESION_REQUERIDA');
 const args=[config.labId,session.user_id];
 const grants=(await c.query(`SELECT permission,scope,dentist_id FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,args)).rows;
 const memberships=(await c.query(`SELECT role_id FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,args)).rows;
 if(memberships.length) grants.push(...(await c.query(`SELECT permission,scope,dentist_id FROM role_permissions WHERE laboratory_id=$1 AND role_id=ANY($2::uuid[]) ${lock?'FOR SHARE':''}`,[config.labId,memberships.map(r=>r.role_id)])).rows);
 const links=(await c.query(`SELECT dentist_id FROM user_dentist_links WHERE laboratory_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,args)).rows.map(r=>r.dentist_id);
 return {...session,grants,links};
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
