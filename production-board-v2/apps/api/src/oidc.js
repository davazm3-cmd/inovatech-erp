import * as oidc from 'openid-client';
import {createHash} from 'node:crypto';
import {digest,secret,ApiError,authFor,csrf,politicaSegundoFactor,segundoFactorPresente,requiereSegundoFactor} from './security.js';
// Cookies HttpOnly y SameSite=Lax. Secure en producción (https); en desarrollo la pila local es http en 127.0.0.1.
let cookieOptions={httpOnly:true,sameSite:'lax',secure:true,path:'/'};
const isNavigation=req=>req.headers['sec-fetch-mode']==='navigate'||String(req.headers.accept||'').includes('text/html');
const esc=v=>String(v).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const sha256b64=v=>createHash('sha256').update(v).digest('base64');

// Páginas fijas para navegaciones (sin datos del intento, del token ni de la cuenta). Fuera de navegación, cada rechazo
// conserva su contrato JSON {code,message,request_id}.
function pagina(titulo,parrafos,{acciones=[],formulario='',script=null,formAction="'none'"}={}) {
 const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titulo)}</title></head>
<body><main><h1>${esc(titulo)}</h1>
${parrafos.map(p=>`<p>${esc(p)}</p>`).join('\n')}${formulario}
${acciones.map(([href,texto])=>`<p><a href="${esc(href)}">${esc(texto)}</a></p>`).join('\n')}</main>${script?`<script>${script}</script>`:''}</body></html>`;
 const csp=`default-src 'none'; base-uri 'none'; form-action ${formAction}; frame-ancestors 'none'${script?`; script-src 'sha256-${sha256b64(script)}'`:''}`;
 return {html,csp};
}
function enviarPagina(reply,status,{html,csp}) {
 return reply.code(status).type('text/html; charset=utf-8').header('Content-Security-Policy',csp).send(html);
}
// Callback rechazado (sin intento válido, vencido, reutilizado o intercambio fallido): sigue siendo 400 y no crea sesión.
// En una navegación del navegador se presenta una página fija, sin datos del intento, con una acción explícita que inicia
// un login NUEVO (/auth/login genera estado nuevo); sin redirección automática.
const RECOVERY_PAGE=pagina('No se pudo completar el inicio de sesión',[
 'Este intento de inicio de sesión ya no es válido: pudo usarse antes, vencer o venir de otra pestaña o de un formulario enviado de nuevo. Por seguridad no se reutiliza y no se abrió ninguna sesión.'],
 {acciones:[['/auth/login','Iniciar sesión de nuevo'],['/alta-local','Volver a la aplicación']]});
// Rechazos explicados al navegante (AUD-18): mismo texto para cada causa, sin revelar la cuenta.
const PAGINAS={
 PROVEEDOR_IDENTIDAD_NO_DISPONIBLE:[503,pagina('El servicio de inicio de sesión no responde',[
  'El proveedor de identidad del laboratorio no responde en este momento. Las sesiones ya abiertas siguen funcionando.',
  'Intente de nuevo en unos minutos. Si el problema sigue, avise a quien opera el sistema.'],{acciones:[['/auth/login','Intentar de nuevo'],['/','Volver al inicio']]})],
 IDENTIDAD_NO_VINCULADA:[403,pagina('Su cuenta no tiene acceso al sistema',[
  'Inició sesión en el proveedor de identidad, pero esa cuenta no está dada de alta en el sistema del laboratorio, o su acceso está suspendido.',
  'Si Administración le dio un enlace de invitación, ábralo y siga sus pasos. Si no, pida acceso a Administración del laboratorio.'],{acciones:[['/','Volver al inicio']]})],
 SEGUNDO_FACTOR_REQUERIDO:[403,pagina('Su cuenta necesita segundo factor',[
  'Su cuenta administra el laboratorio o ve dinero o costos, y por eso debe entrar con un segundo factor (por ejemplo, un código de una aplicación de autenticación).',
  'No se abrió ninguna sesión. Pida a quien opera el proveedor de identidad que le active el segundo factor y vuelva a iniciar sesión.'],{acciones:[['/auth/login','Iniciar sesión de nuevo'],['/','Volver al inicio']]})],
 INVITACION_INVALIDA:[400,pagina('La invitación no es válida',[
  'El código de invitación no existe, ya se usó o la invitación fue cancelada. Cada código sirve una sola vez.',
  'Pida a Administración del laboratorio un enlace nuevo.'],{acciones:[['/','Volver al inicio']]})],
 INVITACION_VENCIDA:[410,pagina('La invitación venció',[
  'El código de invitación ya venció (vale 72 horas desde que se generó).',
  'Pida a Administración del laboratorio que genere un enlace nuevo desde Configuración › Usuarios.'],{acciones:[['/','Volver al inicio']]})],
 IDENTIDAD_YA_VINCULADA:[409,pagina('Esa cuenta ya tiene acceso',[
  'La cuenta con la que inició sesión ya está vinculada a una persona del sistema, así que la invitación no se usó y sigue pendiente.',
  'Si la invitación es para otra persona, ciérrele la sesión del proveedor y ábrala con su propia cuenta. Si es usted, entre con «Iniciar sesión».'],{acciones:[['/auth/salir','Cerrar la sesión del proveedor'],['/','Volver al inicio']]})],
 ORIGEN_INVALIDO:[403,pagina('Solicitud rechazada',[
  'La solicitud no vino de la página de invitación de este sistema. Abra de nuevo el enlace que le dio Administración.'],{acciones:[['/','Volver al inicio']]})],
};
const MENSAJES={
 PROVEEDOR_IDENTIDAD_NO_DISPONIBLE:'El proveedor de identidad no responde; las sesiones abiertas siguen funcionando. Intente de nuevo en unos minutos.',
 IDENTIDAD_NO_VINCULADA:'La cuenta del proveedor no está dada de alta en el laboratorio.',
 SEGUNDO_FACTOR_REQUERIDO:'La cuenta debe entrar con segundo factor.',
 INVITACION_INVALIDA:'El código de invitación no existe, ya se usó o la invitación fue cancelada.',
 INVITACION_VENCIDA:'El código de invitación venció.',
 IDENTIDAD_YA_VINCULADA:'La cuenta ya está vinculada a otra persona del sistema.',
 ORIGEN_INVALIDO:'Origen no permitido.',
};
// Errores de accept_user_invitation (057) que el navegante debe entender; los demás son técnicos (503).
const RECHAZOS_INVITACION=new Set(['INVITACION_INVALIDA','INVITACION_VENCIDA','IDENTIDAD_YA_VINCULADA','ROL_INEXISTENTE','PERMISO_PROTEGIDO']);

// Página de invitación (AUD-18): el enlace que entrega Administración es /auth/invitacion#<código>. El fragmento nunca
// viaja al servidor ni a los registros del proxy; el script (único, con su huella en la CSP) lo pasa al campo y lo borra de
// la barra de direcciones. Sin JavaScript, la persona pega el código. Enviar el formulario no consume nada: solo inicia
// el inicio de sesión en el proveedor; la invitación se consume en el callback, con la cuenta ya validada.
const SCRIPT_INVITACION="(function(){var h=location.hash.slice(1);var i=document.getElementById('codigo');if(h&&i&&!i.value){i.value=decodeURIComponent(h);}if(h){history.replaceState(null,'',location.pathname);}})();";
const CODIGO=/^[A-Za-z0-9_-]{43}$/;

// H-17 (TRX-08, OPE-05): el descubrimiento del proveedor es diferido y con reintento. La API arranca aunque el proveedor no
// responda: las sesiones ya abiertas solo dependen de la base, y /auth/login responde 503 PROVEEDOR_IDENTIDAD_NO_DISPONIBLE
// hasta que el descubrimiento termina. Tiempo de espera explícito: config.oidcTimeoutSegundos (5 s por omisión) para el
// descubrimiento y config.oidcTimeoutPeticionSegundos (10 s) para cada petición posterior (token, llaves). El reintento de
// fondo crece de 1 s a 30 s y no retiene el proceso.
export function proveedorOidc(config,{registrar=()=>{}}={}) {
 const opciones={timeout:config.oidcTimeoutSegundos??5,...(config.environment==='desarrollo'?{execute:[oidc.allowInsecureRequests]}:{})};
 let cliente=null,enCurso=null,fallos=0,ultimoFallo=0,temporizador=null,cerrado=false;
 const noDisponible=()=>new ApiError(503,'PROVEEDOR_IDENTIDAD_NO_DISPONIBLE',MENSAJES.PROVEEDOR_IDENTIDAD_NO_DISPONIBLE);
 function descubrir() {
  if(cliente) return Promise.resolve(cliente);
  enCurso??=(async()=>{
   try {
    const c=await oidc.discovery(new URL(config.issuer),config.clientId,config.clientSecret,undefined,opciones);
    oidc.enableNonRepudiationChecks(c);
    c.timeout=config.oidcTimeoutPeticionSegundos??10;
    cliente=c;
    if(fallos) registrar({nivel:'info',evento:'proveedor_identidad_disponible',intentos_fallidos:fallos});
    fallos=0;
    return c;
   } catch(e) {
    fallos++;ultimoFallo=Date.now();
    registrar({nivel:'error',evento:'proveedor_identidad_no_disponible',intento:fallos,causa:String(e?.cause?.code??e?.code??e?.name??'error').slice(0,60),
     mensaje:String(e?.message??e).slice(0,200)});
    throw e;
   } finally {enCurso=null;}
  })();
  return enCurso;
 }
 function calentar() {
  if(cerrado||cliente||temporizador) return;
  descubrir().catch(()=>{
   if(cerrado) return;
   temporizador=setTimeout(()=>{temporizador=null;calentar();},Math.min(30000,1000*2**Math.min(fallos-1,5)));
   temporizador.unref?.();
  });
 }
 return {
  actual:()=>cliente,
  async obtener() {
   if(cliente) return cliente;
   // Justo después de un fallo no se insiste en cada clic: el reintento de fondo sigue.
   if(!enCurso&&fallos&&Date.now()-ultimoFallo<2000) throw noDisponible();
   try {return await descubrir();} catch {throw noDisponible();}
  },
  calentar,
  cerrar() {cerrado=true;clearTimeout(temporizador);temporizador=null;},
  urlAutorizacion:(c,parametros)=>oidc.buildAuthorizationUrl(c,parametros),
  canjear:async(c,url,comprobaciones)=>(await oidc.authorizationCodeGrant(c,url,comprobaciones)).claims(),
  urlCierre:(c,parametros)=>oidc.buildEndSessionUrl(c,parametros),
 };
}

// Destino tras el login: solo rutas internas de la propia aplicación (nunca URL absolutas ni //host). Sin destino
// válido se conserva el comportamiento histórico (/alta-local).
const RETURN_TO=/^\/(?!\/)[A-Za-z0-9\-_/]{0,120}(?:\?[A-Za-z0-9=&_\-.%]{0,200})?$/;
const safeReturn=value=>typeof value==='string'&&RETURN_TO.test(value)&&!value.includes('..')?value:null;

// opciones.proveedor: costura de pruebas (mismo contrato que proveedorOidc). opciones.seguridad(req,evento,datos): una
// línea de registro por cada rechazo de inicio de sesión (H-18, SEG-14), sin token, cuenta ni código.
export async function registerOidc(app,pool,config,{proveedor=proveedorOidc(config),seguridad=()=>{}}={}) {
 cookieOptions={...cookieOptions,secure:config.environment!=='desarrollo'};
 const politica=politicaSegundoFactor(config);
 const issuerOrigin=new URL(config.issuer).origin;
 // Responde un rechazo: página fija en navegación, JSON fuera de ella. Siempre deja su línea de registro.
 function rechazar(req,reply,code,evento='inicio_sesion_rechazado') {
  seguridad(req,evento,{motivo:code});
  const p=PAGINAS[code];
  if(p&&isNavigation(req)) return enviarPagina(reply,p[0],p[1]);
  throw new ApiError(p?.[0]??400,code,MENSAJES[code]??code);
 }
 function rejectCallback(req,reply,motivo) {
  seguridad(req,'inicio_sesion_rechazado',{motivo});
  if(!isNavigation(req)) throw new ApiError(400,'OIDC_INVALIDO');
  return enviarPagina(reply,400,RECOVERY_PAGE);
 }
 // Intento de inicio de sesión ligado a este navegador (cookie HttpOnly de 5 min): estado, nonce y PKCE; con invitación,
 // la huella de su código (nunca el código).
 async function iniciarIntento(reply,client,{invitacion=null}={}) {
  const token=secret(),state=oidc.randomState(),nonce=oidc.randomNonce(),verifier=oidc.randomPKCECodeVerifier();
  await pool.query('DELETE FROM oidc_attempts WHERE expires_at<now()');
  await pool.query("INSERT INTO oidc_attempts(token_hash,state,nonce,verifier,expires_at,invitation_code_hash) VALUES($1,$2,$3,$4,now()+interval '5 minutes',$5)",
   [digest(token),state,nonce,verifier,invitacion]);
  const url=proveedor.urlAutorizacion(client,{redirect_uri:config.redirectUri,scope:'openid profile',state,nonce,
   code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256',prompt:'login'});
  reply.setCookie('innovatech_oidc',token,{...cookieOptions,maxAge:300});
  return url;
 }

 app.get('/auth/login',async(req,reply)=>{
  let client;
  try {client=await proveedor.obtener();} catch(e) {if(e instanceof ApiError) return rechazar(req,reply,e.code,'proveedor_no_disponible'); throw e;}
  const url=await iniciarIntento(reply,client);
  const back=safeReturn(req.query?.return_to);
  if(back) reply.setCookie('innovatech_return',back,{...cookieOptions,maxAge:300});
  else if(req.cookies?.innovatech_return) reply.clearCookie('innovatech_return',cookieOptions);
  return reply.redirect(url.href);
 });

 app.get('/auth/callback',async(req,reply)=>{
  const token=req.cookies.innovatech_oidc;
  reply.clearCookie('innovatech_oidc',cookieOptions);
  if(!token) return rejectCallback(req,reply,'SIN_INTENTO');
  // Sin proveedor no se consume el intento: el mismo navegador puede reintentar cuando vuelva.
  let client;
  try {client=await proveedor.obtener();} catch(e) {if(e instanceof ApiError) return rechazar(req,reply,e.code,'proveedor_no_disponible'); throw e;}
  // Delete+return atomically consumes the browser-bound state once, including failed callbacks.
  const attempt=(await pool.query('DELETE FROM oidc_attempts WHERE token_hash=$1 AND expires_at>now() RETURNING *',[digest(token)])).rows[0];
  if(!attempt) return rejectCallback(req,reply,'INTENTO_INVALIDO');
  let claims;
  try {
   claims=await proveedor.canjear(client,new URL(req.raw.url,config.origin),{
    expectedState:attempt.state,expectedNonce:attempt.nonce,pkceCodeVerifier:attempt.verifier,idTokenExpected:true,
   });
  } catch {return rejectCallback(req,reply,'CANJE_FALLIDO');}
  const conSegundoFactor=segundoFactorPresente(claims,politica);
  const c=await pool.connect();
  let aceptada=null;
  try {
   await c.query('BEGIN');
   let user=(await c.query(`SELECT u.id FROM users u JOIN user_identities i ON (u.laboratory_id,u.id)=(i.laboratory_id,i.user_id)
    WHERE i.issuer=$1 AND i.subject=$2 AND u.laboratory_id=$3 AND u.active FOR SHARE OF u,i`,[config.issuer,claims.sub,config.labId])).rows[0];
   if(attempt.invitation_code_hash) {
    // La cuenta ya tiene acceso: la invitación no se consume (la función lo vuelve a comprobar bajo bloqueo).
    if(user) throw new ApiError(409,'IDENTIDAD_YA_VINCULADA',MENSAJES.IDENTIDAD_YA_VINCULADA);
    try {
     await c.query('SAVEPOINT aceptar');
     aceptada=(await c.query('SELECT usuario,invitacion FROM accept_user_invitation($1,$2,$3)',[attempt.invitation_code_hash,config.issuer,claims.sub])).rows[0];
    } catch(e) {
     const m=e?.code==='P0001'?/^([A-Z_]+):/.exec(String(e.message)):null;
     if(!m||!RECHAZOS_INVITACION.has(m[1])) throw e;
     await c.query('ROLLBACK TO SAVEPOINT aceptar');
     throw new ApiError(400,['ROL_INEXISTENTE','PERMISO_PROTEGIDO'].includes(m[1])?'INVITACION_INVALIDA':m[1]);
    }
    user={id:aceptada.usuario};
   }
   if(!user) throw new ApiError(403,'IDENTIDAD_NO_VINCULADA',MENSAJES.IDENTIDAD_NO_VINCULADA);
   // Una cuenta gestionada como usuario portal no reabre sesión cuando todos sus contextos están suspendidos.
   // Conserva el acceso si también tiene otro contexto activo o una autoridad interna independiente.
   const access=(await c.query(`SELECT
    EXISTS(SELECT 1 FROM capture_portal_lifecycle l JOIN order_contexts ctx
     ON(ctx.laboratory_id,ctx.id)=(l.laboratory_id,l.context_id)
     WHERE ctx.laboratory_id=$1 AND ctx.user_id=$2) AS managed_portal,
    EXISTS(SELECT 1 FROM order_contexts ctx WHERE ctx.laboratory_id=$1 AND ctx.user_id=$2 AND ctx.active) AS active_context,
    EXISTS(SELECT 1 FROM user_grants g WHERE g.laboratory_id=$1 AND g.user_id=$2 AND g.scope='laboratorio') AS internal_grant,
    EXISTS(SELECT 1 FROM user_roles r WHERE r.laboratory_id=$1 AND r.user_id=$2) AS internal_role`,[config.labId,user.id])).rows[0];
   if(access.managed_portal&&!access.active_context&&!access.internal_grant&&!access.internal_role)
    throw new ApiError(403,'IDENTIDAD_NO_VINCULADA',MENSAJES.IDENTIDAD_NO_VINCULADA);
   // Segundo factor (AUD-18): Administración y quien ve dinero o costos. Si falta, no se abre sesión y la invitación (si
   // la había) queda pendiente: todo se revierte.
   if(politica.exigir&&!conSegundoFactor) {
    const permisos=(await c.query(`SELECT permission FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND scope='laboratorio'
     UNION SELECT p.permission FROM user_roles r JOIN role_permissions p ON (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
     WHERE r.laboratory_id=$1 AND r.user_id=$2 AND p.scope='laboratorio'`,[config.labId,user.id])).rows.map(r=>r.permission);
    const portalEconomia=(await c.query(`SELECT 1 FROM order_contexts ctx JOIN order_context_grants g
      ON(g.laboratory_id,g.context_id)=(ctx.laboratory_id,ctx.id)
      WHERE ctx.laboratory_id=$1 AND ctx.user_id=$2 AND ctx.active AND g.permission='orders.economy.read' LIMIT 1`,
      [config.labId,user.id])).rowCount>0;
    if(requiereSegundoFactor(permisos)||portalEconomia) throw new ApiError(403,'SEGUNDO_FACTOR_REQUERIDO',MENSAJES.SEGUNDO_FACTOR_REQUERIDO);
   }
   if(req.cookies.innovatech_session) await c.query('UPDATE sessions SET revoked=true WHERE token_hash=$1',[digest(req.cookies.innovatech_session)]);
   const session=secret();
   // Vigencia de la sesión: 8 h, salvo que `accesos.politica` configure otra (4, 8 o 24 h).
   let horas=8;
   const politicaAcceso=(await c.query(`SELECT v.payload FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
    WHERE s.laboratory_id=$1 AND s.scope='accesos.politica'`,[config.labId])).rows[0]?.payload;
   if([4,8,24].includes(politicaAcceso?.expira_sesion_horas)) horas=politicaAcceso.expira_sesion_horas;
   await c.query('INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at,second_factor) VALUES($1,$2,$3,$4,now()+make_interval(hours=>$5),$6)',
    [digest(session),config.labId,user.id,secret(),horas,conSegundoFactor]);
   await c.query('COMMIT');
   reply.setCookie('innovatech_session',session,{...cookieOptions,maxAge:horas*60*60});
  } catch(e) {
   await c.query('ROLLBACK');
   if(e instanceof ApiError&&PAGINAS[e.code]) return rechazar(req,reply,e.code);
   throw e;
  } finally {c.release();}
  if(aceptada) seguridad(req,'invitacion_aceptada',{invitacion:aceptada.invitacion,usuario:aceptada.usuario});
  const back=aceptada?null:safeReturn(req.cookies.innovatech_return);
  reply.clearCookie('innovatech_return',cookieOptions);
  return reply.redirect(back||(aceptada?'/':'/alta-local'));
 });

 // ── Aceptar una invitación (AUD-18) ─────────────────────────────────────────────────────────────────────────────────
 app.get('/auth/invitacion',async(req,reply)=>{
  const formulario=`
<form method="post" action="/auth/invitacion"><p><label for="codigo">Código de invitación</label><br>
<input id="codigo" name="codigo" type="text" autocomplete="off" spellcheck="false" size="50" maxlength="60" required></p>
<p><button type="submit">Continuar con mi cuenta</button></p></form>`;
  // Con «no-referrer» el navegador envía `Origin: null` en el POST del formulario; «same-origin» conserva el origen propio
  // (que se comprueba) y no lo revela al proveedor.
  reply.header('Referrer-Policy','same-origin');
  return enviarPagina(reply,200,pagina('Aceptar la invitación',[
   'Administración del laboratorio le dio este enlace para entrar al sistema. Continúe con su cuenta del proveedor de identidad: al terminar, su cuenta queda vinculada con los roles de la invitación y se abre su sesión.',
   'El código sirve una sola vez y vence a las 72 horas. Si ya no funciona, pida uno nuevo a Administración.'],
  {formulario,script:SCRIPT_INVITACION,formAction:`'self' ${issuerOrigin}`}));
 });
 // El formulario llega como application/x-www-form-urlencoded: solo esta ruta lo interpreta (contexto encapsulado).
 await app.register(async rutas=>{
  rutas.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string',bodyLimit:2048},(req,body,done)=>{
   try {done(null,Object.fromEntries(new URLSearchParams(body)));} catch(e) {done(e);}
  });
  rutas.post('/auth/invitacion',async(req,reply)=>{
   // Formulario de esta misma página: el navegador envía Origin en todo POST.
   if(req.headers.origin!==config.origin) return rechazar(req,reply,'ORIGEN_INVALIDO','invitacion_rechazada');
   const codigo=String(req.body?.codigo??'').trim();
   if(!CODIGO.test(codigo)) return rechazar(req,reply,'INVITACION_INVALIDA','invitacion_rechazada');
   const huella=digest(codigo);
   const inv=(await pool.query('SELECT status,code_expires_at>clock_timestamp() AS vigente FROM user_invitations WHERE laboratory_id=$1 AND code_hash=$2',
    [config.labId,huella])).rows[0];
   if(!inv||inv.status!=='pendiente') return rechazar(req,reply,'INVITACION_INVALIDA','invitacion_rechazada');
   if(!inv.vigente) return rechazar(req,reply,'INVITACION_VENCIDA','invitacion_rechazada');
   let client;
   try {client=await proveedor.obtener();} catch(e) {if(e instanceof ApiError) return rechazar(req,reply,e.code,'proveedor_no_disponible'); throw e;}
   const url=await iniciarIntento(reply,client,{invitacion:huella});
   if(req.cookies?.innovatech_return) reply.clearCookie('innovatech_return',cookieOptions);
   return reply.redirect(url.href,303);
  });
 });

 app.post('/auth/logout',async(req,reply)=>{
  const auth=await authFor(pool,config,req.cookies.innovatech_session);csrf(req,auth,config);
  await pool.query('UPDATE sessions SET revoked=true WHERE token_hash=$1',[auth.token_hash]);
  return reply.clearCookie('innovatech_session',cookieOptions).code(204).send();
 });
 // Salir (SEG-09): cierra SIEMPRE la sesión local de este navegador y después la del proveedor de identidad (sin esto,
 // «Iniciar sesión» reabriría la misma cuenta por SSO y no se podría cambiar de usuario). Keycloak pide confirmar porque no
 // se conserva el id_token. Si el proveedor no responde, la sesión local queda cerrada igual y se vuelve al inicio.
 app.get('/auth/salir',async(req,reply)=>{
  const t=req.cookies.innovatech_session;
  if(t) await pool.query('UPDATE sessions SET revoked=true WHERE token_hash=$1 AND NOT revoked',[digest(t)]);
  reply.clearCookie('innovatech_session',cookieOptions);
  const client=proveedor.actual()??await proveedor.obtener().catch(()=>null);
  return reply.redirect(client?proveedor.urlCierre(client,{post_logout_redirect_uri:`${config.origin}/`}).href:'/');
 });
 return proveedor;
}
