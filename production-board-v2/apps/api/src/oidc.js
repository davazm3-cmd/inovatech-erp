import * as oidc from 'openid-client';
import {digest,secret,ApiError,authFor,csrf} from './security.js';
// Cookies HttpOnly y SameSite=Lax. Secure en producción (https); en desarrollo la pila local es http en 127.0.0.1.
let cookieOptions={httpOnly:true,sameSite:'lax',secure:true,path:'/'};
// Callback rechazado (sin intento válido, vencido, reutilizado o intercambio fallido): sigue siendo 400 y no crea sesión.
// En una navegación del navegador se presenta una página fija, sin datos del intento, con una acción explícita que inicia
// un login NUEVO (/auth/login genera estado nuevo); sin redirección automática. Las peticiones no navegacionales conservan
// el contrato JSON OIDC_INVALIDO.
const RECOVERY_PAGE=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Inicio de sesión no completado</title></head>
<body><main><h1>No se pudo completar el inicio de sesión</h1>
<p>Este intento de inicio de sesión ya no es válido: pudo usarse antes, vencer o venir de otra pestaña o de un formulario enviado de nuevo. Por seguridad no se reutiliza y no se abrió ninguna sesión.</p>
<p><a href="/auth/login">Iniciar sesión de nuevo</a></p>
<p><a href="/alta-local">Volver a la aplicación</a></p></main></body></html>`;
const isNavigation=req=>req.headers['sec-fetch-mode']==='navigate'||String(req.headers.accept||'').includes('text/html');
// Destino tras el login: solo rutas internas de la propia aplicación (nunca URL absolutas ni //host). Sin destino
// válido se conserva el comportamiento histórico (/alta-local).
const RETURN_TO=/^\/(?!\/)[A-Za-z0-9\-_/]{0,120}(?:\?[A-Za-z0-9=&_\-.%]{0,200})?$/;
const safeReturn=value=>typeof value==='string'&&RETURN_TO.test(value)&&!value.includes('..')?value:null;
function rejectCallback(req,reply) {
 if(!isNavigation(req)) throw new ApiError(400,'OIDC_INVALIDO');
 return reply.code(400).type('text/html; charset=utf-8')
  .header('Content-Security-Policy',"default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'").send(RECOVERY_PAGE);
}
export async function registerOidc(app,pool,config) {
 cookieOptions={...cookieOptions,secure:config.environment!=='desarrollo'};
 // Solo el Keycloak local de desarrollo se consulta por http.
 const client=await oidc.discovery(new URL(config.issuer),config.clientId,config.clientSecret,undefined,
  config.environment==='desarrollo'?{execute:[oidc.allowInsecureRequests]}:undefined);
 oidc.enableNonRepudiationChecks(client);
 app.get('/auth/login',async(req,reply)=>{
  const token=secret(),state=oidc.randomState(),nonce=oidc.randomNonce(),verifier=oidc.randomPKCECodeVerifier();
  await pool.query('DELETE FROM oidc_attempts WHERE expires_at<now()');
  await pool.query("INSERT INTO oidc_attempts VALUES($1,$2,$3,$4,now()+interval '5 minutes')",[digest(token),state,nonce,verifier]);
  const url=oidc.buildAuthorizationUrl(client,{redirect_uri:config.redirectUri,scope:'openid profile',state,nonce,
   code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256',prompt:'login'});
  const back=safeReturn(req.query?.return_to);
  if(back) reply.setCookie('innovatech_return',back,{...cookieOptions,maxAge:300});
  else if(req.cookies?.innovatech_return) reply.clearCookie('innovatech_return',cookieOptions);
  return reply.setCookie('innovatech_oidc',token,{...cookieOptions,maxAge:300}).redirect(url.href);
 });
 app.get('/auth/callback',async(req,reply)=>{
  const token=req.cookies.innovatech_oidc;
  reply.clearCookie('innovatech_oidc',cookieOptions);
  if(!token) return rejectCallback(req,reply);
  // Delete+return atomically consumes the browser-bound state once, including failed callbacks.
  const attempt=(await pool.query('DELETE FROM oidc_attempts WHERE token_hash=$1 AND expires_at>now() RETURNING *',[digest(token)])).rows[0];
  if(!attempt) return rejectCallback(req,reply);
  let claims;
  try {
   const tokens=await oidc.authorizationCodeGrant(client,new URL(req.raw.url,config.origin),{
    expectedState:attempt.state,expectedNonce:attempt.nonce,pkceCodeVerifier:attempt.verifier,idTokenExpected:true,
   });
   claims=tokens.claims();
  } catch {return rejectCallback(req,reply);}
  const c=await pool.connect();
  try {
   await c.query('BEGIN');
   const user=(await c.query(`SELECT u.id FROM users u JOIN user_identities i ON (u.laboratory_id,u.id)=(i.laboratory_id,i.user_id)
    WHERE i.issuer=$1 AND i.subject=$2 AND u.laboratory_id=$3 AND u.active FOR SHARE OF u,i`,[config.issuer,claims.sub,config.labId])).rows[0];
   if(!user) throw new ApiError(403,'IDENTIDAD_NO_VINCULADA');
   if(req.cookies.innovatech_session) await c.query('UPDATE sessions SET revoked=true WHERE token_hash=$1',[digest(req.cookies.innovatech_session)]);
   const session=secret();
   // Vigencia de la sesión: 8 h, salvo que `accesos.politica` configure otra (4, 8 o 24 h).
   let horas=8;
   const politica=(await c.query(`SELECT v.payload FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
    WHERE s.laboratory_id=$1 AND s.scope='accesos.politica'`,[config.labId])).rows[0]?.payload;
   if([4,8,24].includes(politica?.expira_sesion_horas)) horas=politica.expira_sesion_horas;
   await c.query('INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+make_interval(hours=>$5))',[digest(session),config.labId,user.id,secret(),horas]);
   await c.query('COMMIT');
   reply.setCookie('innovatech_session',session,{...cookieOptions,maxAge:horas*60*60});
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
  const back=safeReturn(req.cookies.innovatech_return);
  reply.clearCookie('innovatech_return',cookieOptions);
  return reply.redirect(back||'/alta-local');
 });
 app.post('/auth/logout',async(req,reply)=>{
  const auth=await authFor(pool,config,req.cookies.innovatech_session);csrf(req,auth,config);
  await pool.query('UPDATE sessions SET revoked=true WHERE token_hash=$1',[auth.token_hash]);
  return reply.clearCookie('innovatech_session',cookieOptions).code(204).send();
 });
 // Cierre también en el proveedor de identidad: sin esto, «Iniciar sesión» reabriría la misma cuenta por SSO y no se
 // podría cambiar de usuario. Keycloak pide confirmar porque no se conserva el id_token.
 app.get('/auth/salir',async(req,reply)=>
  reply.redirect(oidc.buildEndSessionUrl(client,{post_logout_redirect_uri:`${config.origin}/`}).href));
}
