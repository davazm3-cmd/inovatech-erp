import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import pg from 'pg';
import {registerOidc} from './oidc.js';
import {registerOrders} from './orders.js';
import {registerManualPaymentGrants} from './manual-payment-grants.js';
import {registerResolutions} from './resolutions.js';
import {registerSurtido} from './surtido.js';
import {registerSurtidoQueries} from './surtido-queries.js';
import {registerRecepcion} from './recepcion.js';
import {registerEventQueries} from './event-queries.js';
import {assertLaboratoryTimezone} from './stock-availability.js';
import {authFor,has,readScope,ApiError} from './security.js';
import {parse,pageQuery,uuid} from './contracts.js';
import {customerContext} from './customer-access.js';
import {createDispatcher} from './dispatcher.js';
import {readdir} from 'node:fs/promises';
import {labPermissions} from './comun.js';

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
export async function createApp(config,options={}) {
 const pool=new pg.Pool(config.db);
 const app=Fastify({logger:false,bodyLimit:256*1024});
 // Outbox dispatcher runs only when the host process asks for it (server.js); tests stay in control.
 const dispatcher=options.dispatcher?createDispatcher(pool,config,options.dispatcher===true?{}:options.dispatcher):null;
 app.addHook('onClose',async()=>{await dispatcher?.stop();await pool.end();});
 if(dispatcher) {app.decorate('dispatcher',dispatcher);app.addHook('onReady',async()=>dispatcher.start());}
 try {
  const lab=(await pool.query('SELECT id,synthetic FROM laboratory_context')).rows;
  if(lab.length!==1||lab[0].id!==config.labId||!lab[0].synthetic) throw new Error('Laboratorio local no configurado');
  // Z1: zona horaria operativa obligatoria y válida; sin fallback silencioso.
  await assertLaboratoryTimezone(pool,config);
  await app.register(cookie);
  app.addHook('onRequest',async(req,reply)=>{
   reply.header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff');
   // Session inactivity is refreshed only after validating it, never from a browser identity.
   if(req.url.startsWith('/api/')&&req.cookies.innovatech_session) {
    const auth=await authFor(pool,config,req.cookies.innovatech_session);
    await pool.query('UPDATE sessions SET last_seen_at=now() WHERE token_hash=$1',[auth.token_hash]);
   }
  });
  app.setErrorHandler((error,req,reply)=>{
   const status=error instanceof ApiError?error.status:error.statusCode===413?413:error.statusCode===400?400:503;
   // Error inesperado: se registra en stderr con el request_id que recibe el cliente (sin cookies, cabeceras ni cuerpo).
   if(status===503) console.error(JSON.stringify({level:'error',request_id:req.id,method:req.method,route:req.routeOptions?.url??null,
    code:error.code??null,message:String(error.message).slice(0,300),where:String(error.stack??'').split('\n').slice(1,3).map(l=>l.trim())}));
   reply.code(status).send({code:error.code&&error instanceof ApiError?error.code:status===413?'SOLICITUD_DEMASIADO_GRANDE':status===400?'DATOS_INVALIDOS':'SERVICIO_NO_DISPONIBLE',
    message:error instanceof ApiError?error.message:status===503?'Servicio temporalmente no disponible; conserve la clave de operación.':'Solicitud inválida.',request_id:req.id});
  });
  await registerOidc(app,pool,config);
  app.get('/api/v1/session',async req=>{
   const a=await authFor(pool,config,req.cookies.innovatech_session);
   // Roles y puesto: solo presentación (la autorización usa los permisos efectivos).
   const roles=config.profile==='erp'?(await pool.query(`SELECT r.label FROM user_roles ur JOIN roles r ON (r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id)
    WHERE ur.laboratory_id=$1 AND ur.user_id=$2 ORDER BY r.label`,[config.labId,a.user_id])).rows.map(r=>r.label):[];
   const position=config.profile==='erp'?(await pool.query('SELECT position FROM user_profiles WHERE laboratory_id=$1 AND user_id=$2',[config.labId,a.user_id])).rows[0]?.position??null:null;
   // Nombre e identidad visual configurados (laboratorio.general, identidad.marca): datos de presentación, sin importes.
   const ajustes=config.profile==='erp'?Object.fromEntries((await pool.query(`SELECT s.scope,v.payload FROM settings_current s JOIN settings_versions v
    ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope=ANY($2::text[])`,
    [config.labId,['laboratorio.general','identidad.marca']])).rows.map(r=>[r.scope,r.payload])):{};
   const marca=ajustes['identidad.marca'];
   return {user_id:a.user_id,display_name:a.display_name,auth_revision:a.auth_revision,capabilities:[...new Set(a.grants.map(g=>g.permission))],linked_dentist_ids:a.links,csrf_token:a.csrf_token,synthetic:true,capture_contract:config.allowLegacyCreation?'1':'2',
    // Permisos con alcance laboratorio: la interfaz los usa solo para presentar; el servidor los vuelve a evaluar.
    lab_capabilities:labPermissions(a),laboratory_timezone:config.laboratoryTimezone,profile:config.profile,roles,position,
    laboratory_name:ajustes['laboratorio.general']?.nombre??null,
    branding:marca?{color_primario:marca.color_primario??null,color_secundario:marca.color_secundario??null,fuente:marca.fuente??null}:null};
  });
  app.get('/api/v1/alta/solicitantes',async req=>{
   const a=await authFor(pool,config,req.cookies.innovatech_session);
   if(req.headers['x-order-context']) {
    const {context,customer}=await customerContext(pool,a,parse(uuid,req.headers['x-order-context']));
    if(!context.permissions.includes('orders.create')||!customer||!['independent_dentist','clinic_dentist','lab_staff'].includes(context.kind)) throw new ApiError(403,'NO_AUTORIZADO');
    const q=parse(pageQuery,req.query);
    const rows=(await pool.query(`SELECT d.id,d.display_name FROM dentists d JOIN customer_dentists cd
     ON (cd.laboratory_id,cd.dentist_id)=(d.laboratory_id,d.id)
     WHERE d.laboratory_id=$1 AND cd.customer_id=$2 AND d.active AND cd.active
     AND ($3::uuid IS NULL OR d.id=$3) AND ($4::uuid IS NULL OR d.id>$4)
     AND d.display_name ILIKE $5 ORDER BY d.id LIMIT $6`,[config.labId,customer.id,context.dentist_id,q.cursor||null,`%${q.q}%`,q.limit+1])).rows;
    const page=rows.slice(0,q.limit);
    return {items:page.map(r=>({requesting_dentist_id:r.id,display_name:r.display_name,capture_contexts:[context.kind==='lab_staff'?'por_cuenta_ajena':'propia']})),next_cursor:rows.length>q.limit?page.at(-1).id:null,auth_revision:a.auth_revision,unavailable_reason:rows.length?null:'SIN_SOLICITANTES_AUTORIZADOS'};
   }
   if(!has(a,'ordenes.crear')) throw new ApiError(403,'NO_AUTORIZADO');
   const q=parse(pageQuery,req.query),scope=readScope(a,'ordenes.crear');
   const rows=(await pool.query(`SELECT id,display_name FROM dentists WHERE laboratory_id=$1 AND active
    AND ($2::boolean OR id=ANY($3::uuid[])) AND ($4::uuid IS NULL OR id>$4) AND display_name ILIKE $5 ORDER BY id LIMIT $6`,
    [config.labId,scope.all,scope.dentists,q.cursor||null,`%${q.q}%`,q.limit+1])).rows;
   const any=(await pool.query('SELECT 1 FROM dentists WHERE laboratory_id=$1 AND active AND ($2::boolean OR id=ANY($3::uuid[])) LIMIT 1',[config.labId,scope.all,scope.dentists])).rowCount;
   const page=rows.slice(0,q.limit);
   return {items:page.map(r=>({requesting_dentist_id:r.id,display_name:r.display_name,capture_contexts:[
    ...(a.links.includes(r.id)?['propia']:[]),...(a.grants.some(g=>g.permission==='ordenes.crear'&&(g.scope==='laboratorio'||g.scope==='dentista'&&g.dentist_id===r.id))?['por_cuenta_ajena']:[])]})),
    next_cursor:rows.length>q.limit?page.at(-1).id:null,auth_revision:a.auth_revision,unavailable_reason:any?null:'SIN_SOLICITANTES_AUTORIZADOS'};
  });
  app.get('/api/v1/alta/catalogo',async req=>{
   const a=await authFor(pool,config,req.cookies.innovatech_session);
   if(req.headers['x-order-context']) {
    const {context}=await customerContext(pool,a,parse(uuid,req.headers['x-order-context']));
    if(!context.permissions.includes('orders.create')) throw new ApiError(403,'NO_AUTORIZADO');
   } else if(!has(a,'ordenes.crear')) throw new ApiError(403,'NO_AUTORIZADO');
   const items=(await pool.query(`SELECT i.id AS catalog_item_id,i.current_version AS catalog_item_version,i.category,v.display_name,v.unit,v.details_schema_version
    FROM catalog_items i JOIN catalog_item_versions v ON (i.laboratory_id,i.id,i.current_version)=(v.laboratory_id,v.item_id,v.version)
    WHERE i.laboratory_id=$1 AND v.enabled AND v.synthetic ORDER BY i.category`,[config.labId])).rows;
   return {items,synthetic:true};
  });
  app.get('/api/v1/order-contexts',async req=>{
   const auth=await authFor(pool,config,req.cookies.innovatech_session);
   const rows=(await pool.query('SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND active ORDER BY id',[config.labId,auth.user_id])).rows;
   const items=[];
   for(const row of rows) {
    try {
     const {context,customer}=await customerContext(pool,auth,row.id);
     items.push({context_id:context.id,kind:context.kind,customer:customer?{id:customer.id,kind:customer.kind,display_name:customer.display_name}:null,dentist_id:context.dentist_id,permissions:context.permissions});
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
  // Los módulos del tablero completo (019+) pertenecen al perfil erp; los perfiles heredados conservan su contrato.
  if(config.profile==='erp') await registerModules(app,pool,config,options);
  return app;
 } catch(e) {await app.close();throw e;}
}
