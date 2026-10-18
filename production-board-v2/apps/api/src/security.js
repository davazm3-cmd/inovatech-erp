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

// ── Segundo factor (AUD-18, SEG-07; David 2026-10-06) ────────────────────────────────────────────────────────────────
// Obligatorio para Administración y para quien vea dinero o costos. El proveedor de identidad pide el segundo factor y lo
// declara en el token (amr, RFC 8176, o un acr configurado); la API lo comprueba al abrir la sesión y lo guarda en ella.
// Política: config.segundoFactor = {exigir, acr: [...], amr: [...]}. En producción se exige siempre (decisión de David; no
// se apaga por configuración). En desarrollo, apagado salvo exigir:true (la pila local y las pruebas entran con contraseña).
export const PERMISOS_SEGUNDO_FACTOR=Object.freeze([
 // Administración: accesos y configuración del laboratorio.
 'configuracion.usuarios','configuracion.gestionar',
 // Dinero o costos: nómina y destajo («Pagos y costos»), costos de inventario, Finanzas, economía de órdenes y Caja.
 'nomina.leer','nomina.aprobar','nomina.pagar','destajo.leer','inventario.costos',
 'finanzas.leer','finanzas.facturar','finanzas.cobranza','finanzas.cxp','finanzas.activos','finanzas.reversar','finanzas.configurar',
 'ordenes.economia','logistica.caja',
]);
// Métodos de autenticación (amr, RFC 8176) que acreditan un segundo factor o uno resistente a la suplantación.
export const AMR_SEGUNDO_FACTOR=Object.freeze(['mfa','otp','hwk','swk','sms','tel','sc','fpt','face','iris','retina','vbm']);
export function politicaSegundoFactor(config) {
 const p=config.segundoFactor??{};
 return {exigir:config.environment==='produccion'||p.exigir===true,acr:[...(p.acr??[])],amr:[...(p.amr??AMR_SEGUNDO_FACTOR)]};
}
export function segundoFactorPresente(claims,politica) {
 const amr=Array.isArray(claims?.amr)?claims.amr:[];
 return amr.some(v=>politica.amr.includes(v)) || (typeof claims?.acr==='string'&&politica.acr.includes(claims.acr));
}
export const requiereSegundoFactor=permisos=>permisos.some(p=>PERMISOS_SEGUNDO_FACTOR.includes(p));

// Sesión vigente (s, de su usuario u): la misma condición para autenticar y para refrescar la inactividad.
const SESION_VIGENTE=`s.token_hash=$1 AND s.laboratory_id=$2 AND NOT s.revoked AND u.active
 AND s.expires_at>now() AND s.last_seen_at>now()-interval '30 minutes'`;
export async function authFor(c, config, token, lock=false) {
 if(!token) throw new ApiError(401,'SESION_REQUERIDA');
 // Share locks on the actual authorization rows prevent revocation racing a write.
 const session=(await c.query(`SELECT s.*,u.display_name,u.auth_revision FROM sessions s JOIN users u
 ON (u.laboratory_id,u.id)=(s.laboratory_id,s.user_id)
 WHERE ${SESION_VIGENTE} ${lock?'FOR SHARE OF s,u':''}`,[digest(token),config.labId])).rows[0];
 if(!session) throw new ApiError(401,'SESION_REQUERIDA');
 const args=[config.labId,session.user_id];
 let grants=(await c.query(`SELECT permission,scope,dentist_id FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,args)).rows;
 const memberships=(await c.query(`SELECT role_id FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,args)).rows;
 if(memberships.length) grants.push(...(await c.query(`SELECT permission,scope,dentist_id FROM role_permissions WHERE laboratory_id=$1 AND role_id=ANY($2::uuid[]) ${lock?'FOR SHARE':''}`,[config.labId,memberships.map(r=>r.role_id)])).rows);
 // Una sesión abierta sin segundo factor no ejerce los permisos que lo exigen, aunque se los den después (p. ej., un rol
 // de Finanzas asignado con la sesión abierta): los recupera al volver a entrar con segundo factor.
 let retenidos=[];
 if(!session.second_factor&&politicaSegundoFactor(config).exigir) {
  retenidos=[...new Set(grants.filter(g=>PERMISOS_SEGUNDO_FACTOR.includes(g.permission)).map(g=>g.permission))].sort();
  if(retenidos.length) grants=grants.filter(g=>!PERMISOS_SEGUNDO_FACTOR.includes(g.permission));
 }
 const links=(await c.query(`SELECT dentist_id FROM user_dentist_links WHERE laboratory_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,args)).rows.map(r=>r.dentist_id);
 return {...session,grants,links,permisos_retenidos:retenidos,
  portal_economia_bloqueada:!session.second_factor&&politicaSegundoFactor(config).exigir};
}
// Refresco de la inactividad de una sesión (gancho onRequest): en UNA sentencia valida la sesión con la misma condición que
// authFor y solo entonces mueve last_seen_at; sin sesión vigente, 401. Antes el gancho llamaba a authFor por el pool (cinco
// consultas, cada una con su propia toma de conexión) y después al UPDATE: siete tomas por petición, más la de la ruta. Con
// el pool lleno (volumen en CI, 2026-10-09) cada toma vuelve a la cola; los permisos los calcula la ruta en su transacción.
export async function refrescarSesion(c, config, token) {
 if(!token) throw new ApiError(401,'SESION_REQUERIDA');
 const r=await c.query(`UPDATE sessions s SET last_seen_at=now() FROM users u WHERE (u.laboratory_id,u.id)=(s.laboratory_id,s.user_id)
 AND ${SESION_VIGENTE}`,[digest(token),config.labId]);
 if(!r.rowCount) throw new ApiError(401,'SESION_REQUERIDA');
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
