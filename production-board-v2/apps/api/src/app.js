import Fastify from 'fastify';
import {detallesRechazo} from './captura-errors.js';
import cookie from '@fastify/cookie';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {registerOidc,proveedorOidc} from './oidc.js';
import {registerOrders,contextoRequerido} from './orders.js';
import {registerManualPaymentGrants} from './manual-payment-grants.js';
import {registerResolutions} from './resolutions.js';
import {registerSurtido} from './surtido.js';
import {registerSurtidoQueries} from './surtido-queries.js';
import {registerRecepcion} from './recepcion.js';
import {registerEventQueries} from './event-queries.js';
import {assertLaboratoryTimezone} from './stock-availability.js';
import {authFor,refrescarSesion,ApiError,csrf} from './security.js';
import {parse,pageQuery,uuid} from './contracts.js';
import {customerContext} from './customer-access.js';
import {createDispatcher} from './dispatcher.js';
import {emisorDe} from './cambios.js';
import {crearRefrescadorTablero} from './refrescador-tablero.js';
import {crearRefrescadorLecturas} from './refrescador-lecturas.js';
import {createPlanificador,tareasPlanificador} from './planificador.js';
import {iniciarLimpiezaConsultas} from './consultas-lectura.js';
import {iniciarRetencionHistorial} from './retencion-historial.js';
import {readdir} from 'node:fs/promises';
import {asegurarRecepcionPorRol,labPermissions,labScope,readOnly,accesoValido} from './comun.js';
import {resolverLaboratorio} from './laboratorio.js';
import {vigilarConexiones,calentarConexiones,dbConLaboratorio} from './conexiones.js';
import {verificarVersionEsquema} from './database-identity.js';
import {huellaCodigo} from './huella.js';
import {extension} from './dominio/archivos.js';

// Módulos del tablero (019+): cada archivo de src/modulos/ exporta registrar({app,pool,config,options}).
// Se registran en orden de nombre después de los módulos núcleo; un módulo nunca modifica rutas ajenas.
async function registerModules(app,pool,config,options) {
 const dir=new URL('./modulos/',import.meta.url);
 const files=(await readdir(dir).catch(()=>[])).filter(f=>/^[a-z0-9_-]+\.js$/.test(f)).sort();
 for(const file of files) {
  const mod=await import(new URL(file,dir).href);
  if(typeof mod.registrar!=='function') throw new Error(`Módulo sin registrar(): ${file}`);
  await mod.registrar({app,pool,config,options});
 }
}
// Registro de operación (H-18, OPE-07, SEG-14): una línea JSON por petición y por cada rechazo de seguridad, sin cuerpo,
// cookies, cabeceras ni consulta de la URL. options.registro: true escribe en stdout (server.js); una función recibe cada
// línea (pruebas); sin él no se registra (las suites en proceso).
function registroDe(opcion) {
 if(typeof opcion==='function') return opcion;
 if(opcion===true) return linea=>process.stdout.write(`${JSON.stringify(linea)}\n`);
 return null;
}
// Cabeceras de seguridad de toda respuesta de la API (H-33, SEG-06). Una ruta que entrega un documento propio (página
// OIDC, archivo adjunto) fija su propia Content-Security-Policy. La web estática la sirve el proxy con su propia política
// (docs/ERP-PRODUCCION.md §5).
// A3: IP de origen. En Railway el borde debe poner X-Real-IP y el proxy del portal (deploy/railway/web) la reenvía; la API no
// tiene dominio público, así que solo le llega por ese proxy. Falta confirmar que el borde la reemplaza (STRIDE, punto 35):
// mientras tanto puede venir del cliente. Sin la cabecera (local), la del socket. Solo se registra: no autoriza.
const IP_VALIDA=/^[0-9A-Fa-f:.]{2,45}$/;
export function ipOrigen(req) {
 const h=req.headers['x-real-ip'];
 return typeof h==='string'&&IP_VALIDA.test(h)?h:req.ip;
}
const CSP_API="default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const conTiempo=(promesa,ms)=>{
 let t;
 promesa.catch(()=>{});
 return Promise.race([promesa,new Promise((_,no)=>{t=setTimeout(()=>no(new Error('TIEMPO_AGOTADO')),ms);})]).finally(()=>clearTimeout(t));
};
export async function createApp(config,options={}) {
 // calentarConexiones (server.js y la prueba de volumen): el pool conserva sus `max` conexiones (min = max) y al arrancar se
 // calientan con las lecturas que registran los módulos (conexiones.js). Ni pool.max ni connectionTimeoutMillis cambian.
 const calentar=Boolean(options.calentarConexiones);
 let esquema;const huella=huellaCodigo();
 // RLS etapa 1: el laboratorio se resuelve y valida en el servidor (laboratory_context) con una conexión de arranque, que no
 // lleva la variable de sesión y se cierra; el pool real nace ya con config.labId y fija `innovatech.laboratory_id` en el arranque de
 // cada conexión (conexiones.js, dbConLaboratorio). Así ninguna conexión del pool corre sin laboratorio.
 const arranque=vigilarConexiones(new pg.Pool({...config.db,max:1,min:0}));
 try {config=await resolverLaboratorio(arranque,config);} finally {await arranque.end();}
 const db=dbConLaboratorio(config.db,config.labId);
 const pool=vigilarConexiones(new pg.Pool(calentar?{...db,min:db.max,keepAlive:true}:db));
 try {
  // H-29 (OPE-04): la base debe tener exactamente las migraciones de este código; si no, la API no arranca.
  esquema=await verificarVersionEsquema(pool);
 } catch(e) {await pool.end();throw e;}
 const registro=registroDe(options.registro);
 const registrar=linea=>{if(registro) registro({momento:new Date().toISOString(),...linea});};
 // OPE-08: identificador de petición único entre reinicios y réplicas (Fastify numera req-1, req-2… por proceso).
 const app=Fastify({logger:false,bodyLimit:256*1024,genReqId:()=>randomUUID()});
 // Emisor de cambios de negocio de este pool (P7): los comandos, el despachador y el planificador avisan al confirmar.
 app.decorate('cambios',emisorDe(pool));
 // Lecturas refrescables (P7 sprint 4a): cada módulo registra aquí sus cachés cuyo productor solo depende del cliente y del contexto.
 app.decorate('lecturasRefrescables',[]);
 // Calentadores de arranque (sprint 3): fn(c) dentro de una transacción de solo lectura del refrescador de lecturas.
 app.decorate('calentadoresLectura',[]);
 // Lecturas con las que se calientan las conexiones (cada módulo registra las suyas: fn(c), dentro de una transacción de solo
 // lectura). Se ejecutan antes de arrancar el despachador y el planificador, que también toman conexiones.
 const calentamientos=[];
 app.decorate('calentarConexion',tarea=>{calentamientos.push(tarea);});
 if(calentar) app.addHook('onReady',async()=>{
  const t0=performance.now(),n=await calentarConexiones(pool,calentamientos);
  registrar({nivel:'info',evento:'conexiones_calientes',conexiones:n,lecturas:calentamientos.length,duracion_ms:Math.round(performance.now()-t0)});
 });
 // Outbox dispatcher runs only when the host process asks for it (server.js); tests stay in control.
 const dispatcher=options.dispatcher?createDispatcher(pool,config,options.dispatcher===true?{}:options.dispatcher):null;
 // Proveedor OIDC con descubrimiento diferido (H-17); options.oidc es una costura de pruebas con el mismo contrato.
 const proveedor=options.oidc??proveedorOidc(config,{registrar});
 // AUD-100: planificador de tareas periódicas (planificador.js), también solo si el proceso lo pide (server.js). Apagado de
 // fábrica: aunque arranque, no corre nada hasta que el laboratorio lo encienda con una frecuencia en Configuración.
 // options.planificador: true lo arranca al estar lista la API; un objeto da sus opciones ({iniciar:false} solo lo expone a
 // las pruebas, que llaman a app.planificador.tick()).
 const opcPlan=options.planificador===true?{}:options.planificador||null;
 const planificador=opcPlan?createPlanificador(pool,config,{...opcPlan,tareas:()=>tareasPlanificador(app)}):null;
 // P7 (D-A5b): refrescador del tablero de Producción, solo si el proceso lo pide (server.js y el arnés de volumen); las
 // pruebas que no lo piden conservan «el primer lector produce». options.refrescador: true, o un objeto con costuras de
 // prueba ({antesDeRefrescar}). Conexión propia fuera del cupo del pool.
 const refrescador=options.refrescador?crearRefrescadorTablero(config,{cambios:app.cambios,...(options.refrescador===true?{}:options.refrescador)}):null;
 // Refrescador de lecturas (sprint 4a, extensión de D-A5b): mismo interruptor; options.refrescadorLecturas===false lo deja fuera.
 const refrescadorLecturas=options.refrescador&&options.refrescadorLecturas!==false?crearRefrescadorLecturas(config,{cambios:app.cambios,lecturas:app.lecturasRefrescables,calentadores:app.calentadoresLectura}):null;
 // Hoja de ruta, fila 26: borrado periódico de cortes de lectura vencidos (consultas-lectura.js), solo si el proceso lo pide.
 const limpiezaConsultas=options.limpiezaConsultas?iniciarLimpiezaConsultas(pool,config,{...(options.limpiezaConsultas===true?{}:options.limpiezaConsultas),registrar}):null;
 if(limpiezaConsultas) app.decorate('limpiezaConsultas',limpiezaConsultas);
 // Retención de las marcas de Historial (269, retencion-historial.js), solo si el proceso lo pide.
 const retencionHistorial=options.retencionHistorial?iniciarRetencionHistorial(pool,{...(options.retencionHistorial===true?{}:options.retencionHistorial),registrar}):null;
 if(retencionHistorial) app.decorate('retencionHistorial',retencionHistorial);
 app.addHook('onClose',async()=>{proveedor.cerrar?.();await limpiezaConsultas?.stop();await retencionHistorial?.stop();await dispatcher?.stop();await planificador?.stop();await refrescador?.stop();await refrescadorLecturas?.stop();await pool.end();});
 if(dispatcher) {app.decorate('dispatcher',dispatcher);app.addHook('onReady',async()=>dispatcher.start());}
 // Arranca ya: solo se suscribe al emisor (no toma conexión ni temporiza nada hasta el primer commit con marca).
 if(refrescador) {app.decorate('refrescador',refrescador);refrescador.start();}
 if(refrescadorLecturas) {app.decorate('refrescadorLecturas',refrescadorLecturas);refrescadorLecturas.start();}
 // Arranque (sprint 3 de P7): con calentarConexiones (server.js y el arnés), las lecturas compartidas se producen antes de
 // escuchar; el primer lector tras un reinicio no paga el cálculo en frío. Un fallo no impide arrancar.
 // Se espera hasta topeCalentamientoMs (7 s de fábrica): Fastify corta cada onReady a los 10 s y con un año de datos el
 // calentamiento tarda de 9 a 12,5 s (plan P7 de uso real §6.1). Si no termina, sigue en segundo plano y la API escucha ya;
 // quien lea antes de que termine espera esa producción en curso (tablero) o calcula en frío, como sin calentar.
 const topeCalentamiento=options.topeCalentamientoMs??7000;
 if(calentar&&(refrescador||refrescadorLecturas)) app.addHook('onReady',async()=>{
  const t0=performance.now();
  const listo=Promise.all([refrescador?.calentar(),refrescadorLecturas?.calentar()])
   .catch(e=>registrar({nivel:'aviso',evento:'lecturas_calientes_fallo',mensaje:String(e?.message??e).slice(0,200)}))
   .then(()=>registrar({nivel:'info',evento:'lecturas_calientes',duracion_ms:Math.round(performance.now()-t0)}));
  let tope;
  const vencido=await Promise.race([listo.then(()=>false),new Promise(r=>{tope=setTimeout(()=>r(true),topeCalentamiento);})]);
  clearTimeout(tope);
  if(vencido) registrar({nivel:'aviso',evento:'lecturas_calientes_segundo_plano',tope_ms:topeCalentamiento});
 });
 if(planificador) {app.decorate('planificador',planificador);if(opcPlan.iniciar!==false) app.addHook('onReady',async()=>planificador.start());}
 app.addHook('onReady',async()=>{proveedor.calentar?.();});
 const seguridad=(req,evento,datos={})=>registrar({nivel:'aviso',evento,request_id:req.id,metodo:req.method,
  ruta:req.routeOptions?.url??null,user_id:req.usuarioId??null,ip:ipOrigen(req),...datos});
 // A3 (auditoría a6d120d): negar por defecto. Toda ruta /api y /auth declara config.acceso (comun.js); la que no, responde 403
 // antes de su manejador y deja la línea «ruta_sin_permiso_declarado». app.rutasAcceso lista lo registrado (la prueba lo recorre).
 const rutasAcceso=[];
 app.decorate('rutasAcceso',rutasAcceso);
 app.addHook('onRoute',ro=>{
  if(!/^\/(api|auth)(\/|$)/.test(ro.url)) return;
  const declarado=accesoValido(ro.config?.acceso);
  for(const metodo of [ro.method].flat()) rutasAcceso.push({metodo,ruta:ro.url,acceso:declarado?ro.config.acceso:null});
  // Ronda de seguridad de A3 (David, 2026-11-28): la ruta que declara permisos o sesión exige una sesión vigente antes de su
  // manejador, para que olvidar authFor no la deje abierta. En /api el gancho global ya validó la cookie (req.usuarioId);
  // /auth/logout no pasa por él y se valida aquí. Sin cookie: 401 SESION_REQUERIDA, el mismo que daría authFor.
  if(declarado&&!ro.config.acceso.publica) {
   const exigirSesion=async req=>{
    if(req.usuarioId) return;
    req.usuarioId=await refrescarSesion(pool,config,req.cookies?.innovatech_session);
   };
   ro.onRequest=[exigirSesion,...[ro.onRequest??[]].flat()];
  }
  if(declarado) return;
  const negar=async req=>{
   seguridad(req,'ruta_sin_permiso_declarado',{estado:403});
   throw new ApiError(403,'RUTA_NO_DECLARADA','La ruta no declara su permiso.');
  };
  ro.onRequest=[negar,...[ro.onRequest??[]].flat()];
 });
 try {
  // Z1: zona horaria operativa obligatoria y válida; sin fallback silencioso.
  await assertLaboratoryTimezone(pool,config);
  await app.register(cookie);
  app.addHook('onRequest',async(req,reply)=>{
   reply.header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').header('Content-Security-Policy',CSP_API)
    .header('X-Frame-Options','DENY').header('Referrer-Policy','no-referrer').header('Cross-Origin-Resource-Policy','same-origin');
   if(config.environment==='produccion') reply.header('Strict-Transport-Security','max-age=31536000');
   // Session inactivity is refreshed only after validating it, never from a browser identity.
   // Una sola sentencia y una sola toma de conexión (refrescarSesion); la ruta autentica después en la suya.
   if(req.url.startsWith('/api/')&&req.cookies.innovatech_session) req.usuarioId=await refrescarSesion(pool,config,req.cookies.innovatech_session);
  });
  // CA-004: los comandos con gancho preValidation propio (config.csrfPrimero, ver commandRoute) comprueban sesión y CSRF
  // antes de buscar la orden o autorizar. Se registra antes que los módulos, así que corre primero.
  app.addHook('preValidation',async req=>{
   if(req.routeOptions?.config?.csrfPrimero!==true) return;
   await readOnly(pool,async c=>{csrf(req,await authFor(c,config,req.cookies.innovatech_session),config);});
  });
  if(registro) app.addHook('onResponse',async(req,reply)=>{
   registrar({nivel:reply.statusCode>=500?'error':reply.statusCode>=400?'aviso':'info',evento:'peticion',request_id:req.id,metodo:req.method,
    ruta:req.routeOptions?.url??null,estado:reply.statusCode,duracion_ms:Math.round(reply.elapsedTime*10)/10,
    // A3: quién (si hay sesión) y desde dónde. Sin cookies, cabeceras ni cuerpo.
    user_id:req.usuarioId??null,ip:ipOrigen(req)});
  });
  app.setErrorHandler((error,req,reply)=>{
   const status=error instanceof ApiError?error.status:error.statusCode===413?413:error.statusCode===400?400:503;
   // El cuerpo de un archivo de 70 MiB + 1 se rechaza en el parser, antes de entrar en la ruta.
   // Conservar el tope técnico sin perder el código y el mensaje de R-145.
   const archivoSobreTope=status===413&&error.code==='FST_ERR_CTP_BODY_TOO_LARGE'&&
    ['/api/v1/archivos','/api/v1/captura/preparaciones/:id/archivos'].includes(req.routeOptions?.url);
   const ext=archivoSobreTope?extension(req.query?.nombre??''):null;
   // Error inesperado: se registra en stderr con el request_id que recibe el cliente (sin cookies, cabeceras ni cuerpo).
   if(status===503) console.error(JSON.stringify({level:'error',request_id:req.id,method:req.method,route:req.routeOptions?.url??null,
    code:error.code??null,message:String(error.message).slice(0,300),where:String(error.stack??'').split('\n').slice(1,3).map(l=>l.trim())}));
   // Rechazos de seguridad (SEG-14): sesión, permiso y CSRF, una línea cada uno.
   if(error instanceof ApiError&&(status===401||status===403)) {
    seguridad(req,error.code==='CSRF_INVALIDO'?'csrf_rechazado':status===401?'sesion_rechazada':'permiso_rechazado',{estado:status,codigo:error.code});
   }
   reply.code(status).send({code:archivoSobreTope?'ARCHIVO_DEMASIADO_GRANDE':error.code&&error instanceof ApiError?error.code:status===413?'SOLICITUD_DEMASIADO_GRANDE':status===400?'DATOS_INVALIDOS':'SERVICIO_NO_DISPONIBLE',
    message:archivoSobreTope?`El archivo .${ext??'?'} supera el máximo de 70 MiB para .${ext??'?'}.`:error instanceof ApiError?error.message:status===503?'Servicio temporalmente no disponible; conserva la clave de operación.':'Solicitud inválida.',...(error instanceof ApiError?detallesRechazo(error):{}),request_id:req.id});
  });
  await registerOidc(app,pool,config,{proveedor,seguridad});
  // Salud (OPE-09): comprueba la base con un tiempo límite corto, sin sesión y sin datos. El proveedor de identidad se
  // informa pero no decide el estado (las sesiones abiertas no lo necesitan).
  app.get('/api/v1/salud',{config:{acceso:{publica:'salud para el balanceador: sin sesión y sin datos'}}},async(req,reply)=>{
   try {await conTiempo(pool.query('SELECT 1'),2000);}
   catch {return reply.code(503).send({code:'BASE_NO_DISPONIBLE',message:'La base de datos no responde.',request_id:req.id});}
   return {estado:'ok',base:'ok',proveedor_identidad:proveedor.actual()?'disponible':'no_disponible'};
  });
  // Huella del código y última migración (David, 2026-10-29): npm run erp:sincronizar compara local, dev, main y Railway.
  app.get('/api/v1/version',{config:{acceso:{publica:'huella del código y última migración (erp:sincronizar)'}}},async()=>({huella,migracion:esquema.ultima}));
  app.get('/api/v1/session',{config:{acceso:{sesion:'la propia sesión'}}},async req=>{
   const a=await authFor(pool,config,req.cookies.innovatech_session);
   // Roles y puesto: solo presentación (la autorización usa los permisos efectivos).
   const roles=(await pool.query(`SELECT r.label FROM user_roles ur JOIN roles r ON (r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id)
    WHERE ur.laboratory_id=$1 AND ur.user_id=$2 ORDER BY r.label`,[config.labId,a.user_id])).rows.map(r=>r.label);
   const position=(await pool.query('SELECT position FROM user_profiles WHERE laboratory_id=$1 AND user_id=$2',[config.labId,a.user_id])).rows[0]?.position??null;
   // Nombre e identidad visual configurados (laboratorio.general, identidad.marca): datos de presentación, sin importes.
   const ajustes=Object.fromEntries((await pool.query(`SELECT s.scope,v.payload FROM settings_current s JOIN settings_versions v
    ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope=ANY($2::text[])`,
    [config.labId,['laboratorio.general','identidad.marca']])).rows.map(r=>[r.scope,r.payload]));
   const marca=ajustes['identidad.marca'];
   return {user_id:a.user_id,display_name:a.display_name,auth_revision:a.auth_revision,capabilities:[...new Set(a.grants.map(g=>g.permission))],linked_dentist_ids:a.links,csrf_token:a.csrf_token,capture_contract:'2',
    // Permisos con alcance laboratorio: la interfaz los usa solo para presentar; el servidor los vuelve a evaluar.
    lab_capabilities:labPermissions(a),laboratory_timezone:config.laboratoryTimezone,environment:config.environment,roles,position,
    laboratory_name:ajustes['laboratorio.general']?.nombre??null,
    branding:marca?{color_primario:marca.color_primario??null,color_secundario:marca.color_secundario??null,fuente:marca.fuente??null}:null};
  });
  app.get('/api/v1/alta/solicitantes',{config:{acceso:{sesion:'contexto de captura con orders.create (customerContext)'}}},async req=>{
   const a=await authFor(pool,config,req.cookies.innovatech_session);
   const {context,customer:fixedCustomer}=await customerContext(pool,a,contextoRequerido(req));
   const q=parse(pageQuery.extend({customer_id:uuid.optional()}),req.query);
   const globalReception=context.kind==='lab_staff'&&context.capture_all_customers===true;
   const customer=globalReception&&q.customer_id?(await pool.query('SELECT * FROM customers WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,q.customer_id])).rows[0]:fixedCustomer;
   if(!context.permissions.includes('orders.create')||context.kind==='lab_staff'&&(context.capture_duty!=='reception'||!labScope(a,'ordenes.crear'))||!customer||q.customer_id&&q.customer_id!==customer.id||!['independent_dentist','clinic_dentist','clinic_staff','lab_staff'].includes(context.kind)) throw new ApiError(403,'NO_AUTORIZADO');
   // CA-023: el personal de clínica solo ve dentistas vinculados dentro de su alcance; restringido sin asignaciones = lista vacía.
   const staff=context.kind==='clinic_staff';
   const rows=(await pool.query(`SELECT d.id,d.display_name FROM dentists d JOIN customer_dentists cd
    ON (cd.laboratory_id,cd.dentist_id)=(d.laboratory_id,d.id)
    WHERE d.laboratory_id=$1 AND cd.customer_id=$2 AND d.active AND cd.active
    AND ($3::uuid IS NULL OR d.id=$3) AND ($4::uuid IS NULL OR d.id>$4)
    AND d.display_name ILIKE $5
    AND (NOT $7::boolean OR NOT $8::boolean OR d.id=ANY($9::uuid[]))
    AND (NOT $7::boolean OR NOT $10::boolean OR cd.customer_branch_id=ANY($11::uuid[]))
    ORDER BY d.id LIMIT $6`,[config.labId,customer.id,context.dentist_id,q.cursor||null,`%${q.q}%`,q.limit+1,staff,staff&&context.dentist_scope_restricted===true,context.allowed_dentist_ids??[],staff&&context.branch_scope_restricted===true,context.allowed_branch_ids??[]])).rows;
   const page=rows.slice(0,q.limit);
   return {items:page.map(r=>({requesting_dentist_id:r.id,display_name:r.display_name,capture_contexts:[context.kind==='lab_staff'||staff?'por_cuenta_ajena':'propia']})),next_cursor:rows.length>q.limit?page.at(-1).id:null,auth_revision:a.auth_revision};
  });
  app.get('/api/v1/alta/catalogo',{config:{acceso:{sesion:'contexto de captura con orders.create (customerContext)'}}},async req=>{
   const a=await authFor(pool,config,req.cookies.innovatech_session);
   const {context}=await customerContext(pool,a,contextoRequerido(req));
   if(!context.permissions.includes('orders.create')||context.kind==='lab_staff'&&(context.capture_duty!=='reception'||!labScope(a,'ordenes.crear'))) throw new ApiError(403,'NO_AUTORIZADO');
   const items=(await pool.query(`SELECT i.id AS catalog_item_id,i.current_version AS catalog_item_version,i.category,v.display_name,v.unit,v.details_schema_version
    FROM catalog_items i JOIN catalog_item_versions v ON (i.laboratory_id,i.id,i.current_version)=(v.laboratory_id,v.item_id,v.version)
    WHERE i.laboratory_id=$1 AND v.enabled ORDER BY i.category`,[config.labId])).rows;
   return {items};
  });
  // Entorno de la instalación (desarrollo o produccion), sin sesión: la pantalla de inicio lo muestra.
  app.get('/api/v1/entorno',{config:{acceso:{publica:'entorno de la instalación para la pantalla de inicio'}}},async()=>({environment:config.environment}));
  app.get('/api/v1/order-contexts',{config:{acceso:{sesion:'los contextos de captura del propio usuario'}}},async req=>{
   const auth=await authFor(pool,config,req.cookies.innovatech_session);
   await asegurarRecepcionPorRol(pool,auth);
   const rows=(await pool.query('SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND active ORDER BY id',[config.labId,auth.user_id])).rows;
   const items=[];
   for(const row of rows) {
    try {
     const {context,customer}=await customerContext(pool,auth,row.id);
     items.push({context_id:context.id,kind:context.kind,customer:customer?{id:customer.id,kind:customer.kind,display_name:customer.display_name}:null,dentist_id:context.dentist_id,permissions:context.permissions,capture_all_customers:context.capture_all_customers===true,can_capture:context.permissions.includes('orders.create')&&(context.kind==='lab_staff'?context.capture_duty==='reception'&&labScope(auth,'ordenes.crear'):['independent_dentist','clinic_dentist','clinic_admin','clinic_staff'].includes(context.kind))});
    } catch(e) {if(!(e instanceof ApiError)||e.status!==403) throw e;}
   }
   return {items};
  });
  registerOrders(app,pool,config,options);
  registerManualPaymentGrants(app,pool,config);
  registerResolutions(app,pool,config);
  registerSurtido(app,pool,config,options);
  registerSurtidoQueries(app,pool,config,options);
  registerRecepcion(app,pool,config,options);
  // Consultas de cuarentena (solo lectura). Estados con la MISMA configuración del dispatcher del
  // proceso si se configuró uno; `eventStates` permite fijarla en pruebas sin arrancar ningún dispatcher.
  registerEventQueries(app,pool,config,options.dispatcher&&options.dispatcher!==true?options.dispatcher:(options.eventStates??{}));
  // Módulos del tablero (019+): src/modulos/*.js.
  await registerModules(app,pool,config,options);
  return app;
 } catch(e) {await app.close();throw e;}
}
