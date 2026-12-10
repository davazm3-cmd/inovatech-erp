import * as oidc from 'openid-client';
import {createHash} from 'node:crypto';
import {digest,secret,ApiError,authFor,csrf} from './security.js';
// Cookies HttpOnly y SameSite=Lax. Secure en producción (https); en desarrollo la pila local es http en 127.0.0.1.
let cookieOptions={httpOnly:true,sameSite:'lax',secure:true,path:'/'};
const isNavigation=req=>req.headers['sec-fetch-mode']==='navigate'||String(req.headers.accept||'').includes('text/html');
const esc=v=>String(v).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const sha256b64=v=>createHash('sha256').update(v).digest('base64');

// Páginas fijas para navegaciones (sin datos del intento, del token ni de la cuenta). Fuera de navegación, cada rechazo
// conserva su contrato JSON {code,message,request_id}.
// Estilo en línea de las páginas fijas (tipografía de sistema y colores del ERP); la CSP lo admite solo por su huella.
const ESTILO_PAGINA=`body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:#f2f5f9;color:#141b2d;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.5}
main{width:100%;max-width:26rem;background:#fff;border:1px solid #dde3ec;border-radius:12px;padding:24px;box-shadow:0 1px 3px rgba(20,27,45,.08)}
h1{margin:0 0 12px;font-size:1.25rem}p{margin:0 0 12px;color:#4a5568}a{color:#0f62c8}
label{display:block;margin:12px 0 4px;font-weight:600;color:#141b2d}
input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #c5cedb;border-radius:8px;font:inherit}
button{margin:12px 8px 0 0;padding:8px 16px;border:0;border-radius:8px;background:#0f62c8;color:#fff;font:inherit;font-weight:600;cursor:pointer}
@media(prefers-color-scheme:dark){body{background:#0e121c;color:#f1f4f8}main{background:#161c29;border-color:#262d3d}p{color:#a5aebd}label{color:#f1f4f8}a{color:#5b9cf0}input{background:#0e121c;border-color:#262d3d;color:#f1f4f8}}`;
function pagina(titulo,parrafos,{acciones=[],formulario='',script=null,formAction="'none'"}={}) {
 const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titulo)}</title><style>${ESTILO_PAGINA}</style></head>
<body><main><h1>${esc(titulo)}</h1>
${parrafos.map(p=>`<p>${esc(p)}</p>`).join('\n')}${formulario}
${acciones.map(([href,texto])=>`<p><a href="${esc(href)}">${esc(texto)}</a></p>`).join('\n')}</main>${script?`<script>${script}</script>`:''}</body></html>`;
 const csp=`default-src 'none'; base-uri 'none'; form-action ${formAction}; frame-ancestors 'none'; style-src 'sha256-${sha256b64(ESTILO_PAGINA)}'${script?`; script-src 'sha256-${sha256b64(script)}'`:''}`;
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
  'Intenta de nuevo en unos minutos. Si el problema sigue, avisa a quien opera el sistema.'],{acciones:[['/auth/login','Intentar de nuevo'],['/','Volver al inicio']]})],
 IDENTIDAD_NO_VINCULADA:[403,pagina('Tu cuenta no tiene acceso al sistema',[
  'Iniciaste sesión en el proveedor de identidad, pero esa cuenta no está dada de alta en el sistema del laboratorio, o su acceso está suspendido.',
  'Si Administración te dio un enlace de invitación, ábrelo y sigue sus pasos. Si no, pide acceso a Administración del laboratorio.'],{acciones:[['/','Volver al inicio']]})],
 INVITACION_INVALIDA:[400,pagina('La invitación no es válida',[
  'El código de invitación no existe, ya se usó o la invitación fue cancelada. Cada código sirve una sola vez.',
  'Pide a Administración del laboratorio un enlace nuevo.'],{acciones:[['/','Volver al inicio']]})],
 INVITACION_VENCIDA:[410,pagina('La invitación venció',[
  'El código de invitación ya venció (vale 72 horas desde que se generó).',
  'Pide a Administración del laboratorio que genere un enlace nuevo desde Configuración › Usuarios.'],{acciones:[['/','Volver al inicio']]})],
 IDENTIDAD_YA_VINCULADA:[409,pagina('Esa cuenta ya tiene acceso',[
  'La cuenta con la que inició sesión ya está vinculada a una persona del sistema, así que la invitación no se usó y sigue pendiente.',
  'Si la invitación es para otra persona, ciérrale la sesión del proveedor y ábrela con su propia cuenta. Si eres tú, vuelve al inicio: te lleva a la página de acceso.'],{acciones:[['/auth/salir','Cerrar la sesión del proveedor'],['/','Volver al inicio']]})],
 ORIGEN_INVALIDO:[403,pagina('Solicitud rechazada',[
  'La solicitud no vino de la página de invitación de este sistema. Abre de nuevo el enlace que te dio Administración.'],{acciones:[['/','Volver al inicio']]})],
};
const MENSAJES={
 PROVEEDOR_IDENTIDAD_NO_DISPONIBLE:'El proveedor de identidad no responde; las sesiones abiertas siguen funcionando. Intenta de nuevo en unos minutos.',
 IDENTIDAD_NO_VINCULADA:'La cuenta del proveedor no está dada de alta en el laboratorio.',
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
 let cliente=null,enCurso=null,fallos=0,ultimoFallo=0,temporizador=null,cerrado=false,sinParAvisado=false;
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
  // Solicitud de autorización por PAR (RFC 9126) cuando el proveedor la publica: los parámetros (regreso, estado, nonce,
  // PKCE, prompt) viajan de servidor a servidor y el navegador solo ve client_id y un request_uri de un solo uso. Así la
  // barra de direcciones ya no muestra la vuelta a otro sitio (David, 2026-12-09, aviso de Chrome). Sin PAR publicado se
  // conserva la URL con parámetros. Si el envío falla, el proveedor se trata como no disponible (503), igual que el
  // descubrimiento.
  async urlAutorizacion(c,parametros) {
   if(!c.serverMetadata().pushed_authorization_request_endpoint) {
    // Una sola línea por proceso: el proveedor dejó de publicar PAR y la barra vuelve a mostrar los parámetros.
    if(!sinParAvisado) {sinParAvisado=true;registrar({nivel:'warn',evento:'proveedor_identidad_sin_par'});}
    return oidc.buildAuthorizationUrl(c,parametros);
   }
   try {return await oidc.buildAuthorizationUrlWithPAR(c,parametros);}
   catch(e) {
    registrar({nivel:'error',evento:'proveedor_identidad_par_fallido',causa:String(e?.cause?.code??e?.code??e?.name??'error').slice(0,60),
     mensaje:String(e?.message??e).slice(0,200)});
    throw noDisponible();
   }
  },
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
 // la huella de su código (nunca el código). `crearCuenta` pide al proveedor su registro (prompt=create, OIDC Initiating
 // User Registration) en vez del inicio de sesión: solo lo ofrece la página de invitación (David, 2026-10-23).
 async function iniciarIntento(reply,client,{invitacion=null,crearCuenta=false}={}) {
  const token=secret(),state=oidc.randomState(),nonce=oidc.randomNonce(),verifier=oidc.randomPKCECodeVerifier();
  // Primero la URL (con PAR, un envío al proveedor): si falla, no queda intento ni cookie.
  const url=await proveedor.urlAutorizacion(client,{redirect_uri:config.redirectUri,scope:'openid profile',state,nonce,
   code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256',prompt:crearCuenta?'create':'login'});
  await pool.query('DELETE FROM oidc_attempts WHERE expires_at<now()');
  await pool.query("INSERT INTO oidc_attempts(token_hash,state,nonce,verifier,expires_at,invitation_code_hash) VALUES($1,$2,$3,$4,now()+interval '5 minutes',$5)",
   [digest(token),state,nonce,verifier,invitacion]);
  reply.setCookie('innovatech_oidc',token,{...cookieOptions,maxAge:300});
  return url;
 }

 app.get('/auth/login',{config:{acceso:{publica:'inicio de sesión con el proveedor de identidad'}}},async(req,reply)=>{
  let client;
  try {client=await proveedor.obtener();} catch(e) {if(e instanceof ApiError) return rechazar(req,reply,e.code,'proveedor_no_disponible'); throw e;}
  let url;
  try {url=await iniciarIntento(reply,client);} catch(e) {if(e instanceof ApiError) return rechazar(req,reply,e.code,'proveedor_no_disponible'); throw e;}
  const back=safeReturn(req.query?.return_to);
  if(back) reply.setCookie('innovatech_return',back,{...cookieOptions,maxAge:300});
  else if(req.cookies?.innovatech_return) reply.clearCookie('innovatech_return',cookieOptions);
  return reply.redirect(url.href);
 });

 app.get('/auth/callback',{config:{acceso:{publica:'regreso del proveedor de identidad (estado y nonce firmados)'}}},async(req,reply)=>{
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
   if(req.cookies.innovatech_session) await c.query('UPDATE sessions SET revoked=true WHERE token_hash=$1',[digest(req.cookies.innovatech_session)]);
   const session=secret();
   // La sesión no vence por tiempo ni por inactividad y nadie entra con segundo factor (David, 2026-10-21, punto 1 de
   // CAPTURA-DECISIONES-CIERRE): expires_at queda en 'infinity' y la cookie es de sesión (sin maxAge), así que dura mientras
   // el navegador siga abierto. La cortan cerrar sesión, suspender, dar de baja y revocar el contexto.
   await c.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,'infinity')",
    [digest(session),config.labId,user.id,secret()]);
   await c.query('COMMIT');
   reply.setCookie('innovatech_session',session,cookieOptions);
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
 app.get('/auth/invitacion',{config:{acceso:{publica:'página para canjear una invitación con su código'}}},async(req,reply)=>{
  const formulario=`
<form method="post" action="/auth/invitacion"><p><label for="codigo">Código de invitación</label><br>
<input id="codigo" name="codigo" type="text" autocomplete="off" spellcheck="false" size="50" maxlength="60" required></p>
<p><button type="submit" name="cuenta" value="existente">Entrar con mi cuenta</button>
<button type="submit" name="cuenta" value="nueva">Crear mi cuenta</button></p></form>`;
  // Con «no-referrer» el navegador envía `Origin: null` en el POST del formulario; «same-origin» conserva el origen propio
  // (que se comprueba) y no lo revela al proveedor.
  reply.header('Referrer-Policy','same-origin');
  return enviarPagina(reply,200,pagina('Aceptar la invitación',[
   'Administración del laboratorio te dio este enlace para entrar al sistema. Si ya tienes cuenta de acceso, entra con ella; si no, créala: al terminar, tu cuenta queda vinculada con los roles de la invitación y se abre tu sesión.',
   'El código sirve una sola vez y vence a las 72 horas. Si ya no funciona, pide uno nuevo a Administración.'],
  {formulario,script:SCRIPT_INVITACION,formAction:`'self' ${issuerOrigin}`}));
 });
 // El formulario llega como application/x-www-form-urlencoded: solo esta ruta lo interpreta (contexto encapsulado).
 await app.register(async rutas=>{
  rutas.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string',bodyLimit:2048},(req,body,done)=>{
   try {done(null,Object.fromEntries(new URLSearchParams(body)));} catch(e) {done(e);}
  });
  rutas.post('/auth/invitacion',{config:{acceso:{publica:'canje de invitación: código de un solo uso y Origin del portal'}}},async(req,reply)=>{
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
   let url;
   try {url=await iniciarIntento(reply,client,{invitacion:huella,crearCuenta:req.body?.cuenta==='nueva'});}
   catch(e) {if(e instanceof ApiError) return rechazar(req,reply,e.code,'proveedor_no_disponible'); throw e;}
   if(req.cookies?.innovatech_return) reply.clearCookie('innovatech_return',cookieOptions);
   return reply.redirect(url.href,303);
  });
 });

 app.post('/auth/logout',{config:{acceso:{sesion:'la propia sesión, con CSRF'}}},async(req,reply)=>{
  const auth=await authFor(pool,config,req.cookies.innovatech_session);csrf(req,auth,config);
  await pool.query('UPDATE sessions SET revoked=true WHERE token_hash=$1',[auth.token_hash]);
  return reply.clearCookie('innovatech_session',cookieOptions).code(204).send();
 });
 // Salir (SEG-09, DV-1130-02): POST con sesión, Origin y X-CSRF-Token. Cierra la sesión local de este navegador y responde
 // {url} con la dirección de cierre del proveedor de identidad; la web navega a ella (sin esto, «Iniciar sesión» reabriría
 // la misma cuenta por SSO y no se podría cambiar de usuario). Keycloak pide confirmar porque no se conserva el id_token.
 // Si el proveedor no responde, la sesión local queda cerrada igual y la url es «/».
 app.post('/auth/salir',{config:{acceso:{sesion:'la propia sesión, con CSRF'}}},async(req,reply)=>{
  const auth=await authFor(pool,config,req.cookies.innovatech_session);csrf(req,auth,config);
  await pool.query('UPDATE sessions SET revoked=true WHERE token_hash=$1',[auth.token_hash]);
  reply.clearCookie('innovatech_session',cookieOptions);
  const client=proveedor.actual()??await proveedor.obtener().catch(()=>null);
  return {url:client?proveedor.urlCierre(client,{post_logout_redirect_uri:`${config.origin}/`}).href:'/'};
 });
 // El GET ya no cambia estado: no revoca la sesión local; solo lleva a la pantalla de cierre del proveedor (la usan el aviso
 // «Esa cuenta ya tiene acceso» y la web cuando la sesión ya venció). Cerrar la sesión local exige el POST anterior.
 app.get('/auth/salir',{config:{acceso:{publica:'pantalla de cierre del proveedor de identidad; no cambia estado local'}}},async(req,reply)=>{
  const client=proveedor.actual()??await proveedor.obtener().catch(()=>null);
  return reply.redirect(client?proveedor.urlCierre(client,{post_logout_redirect_uri:`${config.origin}/`}).href:'/');
 });
 return proveedor;
}
