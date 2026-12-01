// Aceptación remota separada de verificar-concurrencia.mjs. Exclusiva de la copia sintética P7.
// Ejecución deliberada: P7_CONFIRM_REMOTE=si y variables P7_* explícitas. Nunca usar .env del ERP.
import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {RUTAS_RAILWAY,evaluarRailwayCincoMinutos,percentil95} from './railway-protocolo.mjs';
import {ARTIFACT_HASH_CODE,parseDeploymentList,parseProcessRss,parseDfBytes,
  assertPerformanceDbServiceId,assertPerformanceDbTunnel,readOwnerIdentityMarker} from './railway-remote-evidence.mjs';

const env=process.env;
const required=(name)=>{if(!env[name])throw Error(`Falta ${name}`);return env[name];};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const assert=(condition,message)=>{if(!condition)throw Error(message);};
assert(required('P7_CONFIRM_REMOTE')==='si','Falta autorización explícita P7_CONFIRM_REMOTE=si');
assert(required('P7_PROJECT_ID')==='12d066fd-d400-4c6d-b3bf-e662475ea46f','Proyecto Railway inesperado');
assert(required('P7_ENVIRONMENT_ID')==='5992742e-7423-48ff-a3db-c117c2f24f23','Entorno Railway inesperado');
assert(uuid.test(required('P7_API_SERVICE_ID')),'Servicio API Railway inválido');
assertPerformanceDbServiceId(required('P7_DB_SERVICE_ID'));
assert(uuid.test(required('P7_DEPLOYMENT_ID'))&&uuid.test(required('P7_DEPLOYMENT_INSTANCE_ID')),
  'Despliegue e instancia Railway requeridos');
assert(/^[0-9a-f]{40}$/.test(required('P7_SOURCE_SHA')),'SHA de fuente inválido');
assert(required('P7_RAILWAY_TOKEN').length>=20,'Token de proyecto Railway requerido');
const sshIdentity=required('P7_SSH_IDENTITY_FILE');
assert(sshIdentity==='/Users/dav/.ssh/id_ed25519_inovatech_railway'&&
  statSync(sshIdentity).isFile(),'Clave SSH dedicada requerida');
assert(required('P7_DB_NAME')==='innovatech_erp_railway_perf_p7','Base de datos fuera de la copia P7');
assert(required('P7_DB_USER')==='innovatech_api','Sondeos y sesiones exigen el rol runtime');
required('P7_DB_OWNER_PASSWORD');
assert(required('P7_LAB_ID')==='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Laboratorio no sintético');
assertPerformanceDbTunnel({host:required('P7_DB_HOST'),port:required('P7_DB_PORT'),
  tlsHost:required('P7_DB_TLS_HOST'),caFile:required('P7_DB_SSL_CA_FILE')});
const base=new URL(required('P7_BASE_URL'));
assert(base.protocol==='https:'&&base.username===''&&base.password===''&&base.pathname==='/'&&
  base.search===''&&base.hash===''&&base.hostname===required('P7_EXPECTED_HOST'),
  'Se requiere HTTPS y host de rendimiento explícito');
assert(base.hostname!=='app.devlop.sbs'&&base.hostname!=='auth.devlop.sbs',
  'El arnés exige un host distinto del portal habitual');
const output=required('P7_RESULT_FILE');
assert(output.startsWith('/private/tmp/')&&!output.includes('..'),'Resultado solo en /private/tmp');
const sslCa=readFileSync(required('P7_DB_SSL_CA_FILE'),'utf8');
const {default:pg}=await import('pg');
const {dbConLaboratorio}=await import('../../../apps/api/src/conexiones.js');
// RLS (etapa 2): el rol runtime remoto lleva fijado el laboratorio sintético P7 (P7_LAB_ID, validado arriba como UUID).
const db=new pg.Pool(dbConLaboratorio({host:required('P7_DB_HOST'),port:Number(required('P7_DB_PORT')),
  database:env.P7_DB_NAME,user:required('P7_DB_USER'),password:required('P7_DB_PASSWORD'),
  ssl:{ca:sslCa,servername:required('P7_DB_TLS_HOST'),rejectUnauthorized:true},max:3,
  connectionTimeoutMillis:5000,statement_timeout:10_000},env.P7_LAB_ID));
const ownerIdentity=new pg.Client({host:env.P7_DB_HOST,port:Number(env.P7_DB_PORT),
  database:env.P7_DB_NAME,user:'innovatech_owner',password:env.P7_DB_OWNER_PASSWORD,
  ssl:{ca:sslCa,servername:env.P7_DB_TLS_HOST,rejectUnauthorized:true},
  connectionTimeoutMillis:5000,statement_timeout:10_000});
let ownerConnected=false;
const lab=env.P7_LAB_ID;
const seedUsers={admin:'a0000000-0000-4000-8000-000000000001',
  coordinador:'a0000000-0000-4000-8000-000000000002',
  tecnico:'a0000000-0000-4000-8000-000000000003',
  calidad:'a0000000-0000-4000-8000-000000000004',
  direccion:'a0000000-0000-4000-8000-000000000008',
  recepcion:'a0000000-0000-4000-8000-000000000009'};
const profiles=['admin','coordinador','direccion','calidad','tecnico'];
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const runtime={sessions:[],dbSamples:[],rssSamples:[],measurementErrors:[]};
const execAsync=promisify(execFile);
const railwayArgs=(service,...args)=>['--project',env.P7_PROJECT_ID,'--environment',env.P7_ENVIRONMENT_ID,
  '--service',service,...args];
const sshArgs=(service,...args)=>['ssh',...railwayArgs(service,'--identity-file',sshIdentity,...args)];
const railwayEnv={...process.env};
delete railwayEnv.P7_DB_PASSWORD;delete railwayEnv.P7_DB_OWNER_PASSWORD;
delete railwayEnv.P7_RAILWAY_TOKEN;
Object.assign(railwayEnv,{RAILWAY_TOKEN:env.P7_RAILWAY_TOKEN,
  RAILWAY_CALLER:'skill:use-railway@1.6.1',RAILWAY_AGENT_SESSION:'p7-railway-acceptance'});
async function railway(args,timeout=20_000){
  const {stdout}=await execAsync('railway',args,
    {env:railwayEnv,timeout,maxBuffer:1024*1024});
  return stdout.trim();
}
async function deploymentEvidence(){
  const localSha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  assert(localSha===env.P7_SOURCE_SHA,'SHA local distinto del candidato declarado');
  const deployments=await railway(['deployment','list',...railwayArgs(env.P7_API_SERVICE_ID,'--limit','100','--json')]);
  const deployment=parseDeploymentList(deployments,env.P7_DEPLOYMENT_ID);
  const remoteDeployment=await railway(sshArgs(env.P7_API_SERVICE_ID,'--deployment-instance',
    env.P7_DEPLOYMENT_INSTANCE_ID,'printenv','RAILWAY_DEPLOYMENT_ID'));
  assert(remoteDeployment===deployment.id,'La instancia SSH no corresponde al despliegue declarado');
  const localHash=execFileSync(process.execPath,['-e',ARTIFACT_HASH_CODE],{encoding:'utf8'}).trim();
  const remoteHash=await railway(sshArgs(env.P7_API_SERVICE_ID,'--deployment-instance',
    env.P7_DEPLOYMENT_INSTANCE_ID,'node','-e',ARTIFACT_HASH_CODE));
  assert(/^[0-9a-f]{64}$/.test(remoteHash)&&remoteHash===localHash,
    'El código de la instancia Railway difiere del candidato local');
  if(deployment.commit_hash)assert(deployment.commit_hash===localSha,
    'Commit en metadatos Railway distinto del candidato');
  return {...deployment,instance_id:env.P7_DEPLOYMENT_INSTANCE_ID,source_sha:localSha,
    artifact_sha256:remoteHash};
}
async function rssProbe(start){
  const status=await railway(sshArgs(env.P7_API_SERVICE_ID,'--deployment-instance',
    env.P7_DEPLOYMENT_INSTANCE_ID,'cat','/proc/1/status'),12_000);
  runtime.rssSamples.push({offset_ms:performance.now()-start,rss_bytes:parseProcessRss(status),
    service_id:env.P7_API_SERVICE_ID,instance_id:env.P7_DEPLOYMENT_INSTANCE_ID});
}
async function dbStorageEvidence(){
  const raw=await railway(sshArgs(env.P7_DB_SERVICE_ID,'df','-B1','/var/lib/postgresql/data'));
  const disk=parseDfBytes(raw);
  assert(disk.available_bytes>=256*1024*1024,'Volumen PostgreSQL con menos de 256 MiB libres');
  return disk;
}
async function guardDb(){
  const q=await db.query(`SELECT current_database() AS name,
    coalesce(shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database'),'') AS mark,
    (SELECT id::text FROM laboratory_context WHERE singleton) AS lab,
    (SELECT environment FROM laboratory_context WHERE singleton) AS lab_environment,
    (SELECT count(*)::int FROM orders WHERE laboratory_id=$1) AS orders,
    (SELECT count(*)::int FROM works WHERE laboratory_id=$1) AS works,
    (SELECT count(*)::int FROM production_units WHERE laboratory_id=$1) AS units,
    (SELECT count(*)::int FROM production_unit_events WHERE laboratory_id=$1) AS unit_events,
    (SELECT count(*)::int FROM stock_movements WHERE laboratory_id=$1) AS movements,
    (SELECT to_char(min(submitted_at),'YYYY-MM-DD') FROM orders WHERE laboratory_id=$1) AS first_order,
    (SELECT to_char(max(submitted_at),'YYYY-MM-DD') FROM orders WHERE laboratory_id=$1) AS last_order,
    public.health_production_valid($1) AS production_projection_valid,
    public.health_custody_valid($1) AS custody_projection_valid,
    public.health_material_valid($1) AS material_projection_valid`,[lab]);
  const row=q.rows[0];
  await ownerIdentity.connect();ownerConnected=true;
  const marker=await readOwnerIdentityMarker(ownerIdentity);
  assert(row.name===env.P7_DB_NAME&&row.mark==='entorno-prueba'&&row.lab===lab&&
    row.lab_environment==='produccion'&&marker?.environment_id==='produccion'&&
    marker?.database_name===row.name&&row.orders>=26_000&&
    row.works>=row.orders&&row.units>0&&row.unit_events>0&&row.movements>0,
    'La base no es la copia anual sintética marcada con entorno-prueba');
  assert(row.production_projection_valid&&row.custody_projection_valid&&row.material_projection_valid,
    'Proyecciones de Salud inválidas tras restauración; reconstruir y validar antes de medir P7');
  for(const user of Object.values(seedUsers)){
    const u=await db.query('SELECT count(*)::int AS n FROM users WHERE laboratory_id=$1 AND id=$2',[lab,user]);
    assert(u.rows[0].n===1,'Falta usuario sembrado para la prueba');
  }
  return {...row,identity_environment:marker.environment_id,identity_database:marker.database_name};
}
async function makeSession(user){
  const token=randomBytes(32).toString('base64url'),csrf=randomBytes(32).toString('base64url');
  const digest=createHash('sha256').update(token).digest('hex');
  await ownerIdentity.query(`INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at,second_factor)
    VALUES($1,$2,$3,$4,now()+interval '1 hour',true)`,[digest,lab,user,csrf]);
  return {user_id:user,token,csrf,segundo_factor:true};
}
async function provision(){
  for(let i=0;i<20;i++){
    const user=randomUUID(),profile=profiles[i%profiles.length];
    await ownerIdentity.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',
      [lab,user,`Railway P7 ${i+1} · SINTÉTICO`]);
    await ownerIdentity.query(`INSERT INTO user_roles(laboratory_id,user_id,role_id)
      SELECT laboratory_id,$2,role_id FROM user_roles WHERE laboratory_id=$1 AND user_id=$3`,
      [lab,user,seedUsers[profile]]);
    runtime.sessions.push({...await makeSession(user),profile});
  }
  runtime.writer=await makeSession(seedUsers.recepcion);
  runtime.admin=await makeSession(seedUsers.admin);
}
async function call(session,path,body,headers={}){
  const started=performance.now();
  try{
    const response=await fetch(new URL(path,base),{method:body===undefined?'GET':'POST',
      headers:{cookie:`innovatech_session=${session.token}`,origin:base.origin,
        'x-csrf-token':session.csrf,...(body===undefined?{}:{'content-type':'application/json',
          'idempotency-key':randomUUID()}),...headers},
      body:body===undefined?undefined:JSON.stringify(body),redirect:'manual',
      signal:AbortSignal.timeout(30_000)});
    const raw=await response.text();
    return {status:response.status,body:raw?JSON.parse(raw):null,ms:performance.now()-started,
      bytes:Buffer.byteLength(raw),error:null};
  }catch(e){return {status:0,body:null,ms:performance.now()-started,bytes:0,error:e.name};}
}
async function fixture(){
  const ctx=(await db.query(`SELECT oc.id,oc.customer_id,cd.dentist_id FROM order_contexts oc
    JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(oc.laboratory_id,oc.customer_id)
    JOIN customer_dentists cd ON (cd.laboratory_id,cd.customer_id)=(oc.laboratory_id,oc.customer_id)
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND cp.code='CLN-001'
      AND cd.active ORDER BY cd.dentist_id LIMIT 1`,[lab,seedUsers.recepcion])).rows[0];
  const item=(await db.query(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version
    FROM catalog_items i JOIN catalog_item_versions v
      ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name='Corona de zirconio · EJEMPLO' LIMIT 1`,[lab])).rows[0];
  assert(ctx&&item,'Falta fixture sintético de captura');
  return {ctx,item};
}
async function writeCycle(fix){
  const {ctx,item}=fix;
  const created=await call(runtime.writer,'/api/v1/orders',{
    contract_version:'2',customer_id:ctx.customer_id,context_id:ctx.id,
    header:{patient_reference:'Railway P7 · SINTÉTICO',requesting_dentist_id:ctx.dentist_id},
    works:[{client_work_key:randomUUID(),category:item.category,catalog_item_id:item.id,
      catalog_item_version:String(item.current_version),quantity:'1',unit:item.unit,
      details_schema_version:item.details_schema_version,details:{}}]},
  {'x-order-context':ctx.id});
  if(created.status!==201) return {captura:created.status,correccion:null,cancelacion:null,visible:false};
  const path=`/api/v1/tablero/ordenes/${created.body.order_id}`;
  const detail=await call(runtime.admin,path);
  if(detail.status!==200)return {captura:201,correccion:detail.status,cancelacion:null,visible:false};
  const changed=await call(runtime.admin,path+'/datos',{
    expected_revision:detail.body.revision,priority:'alta',reason:'Corrección P7 · SINTÉTICO'});
  if(changed.status!==200)return {captura:201,correccion:changed.status,cancelacion:null,visible:false};
  const cancelled=await call(runtime.admin,path+'/cancelacion',{
    expected_revision:changed.body.revision,reason:'Cancelación P7 · SINTÉTICO'});
  const verified=await call(runtime.admin,path);
  return {captura:201,correccion:200,cancelacion:cancelled.status,
    visible:verified.status===200&&verified.body?.estado_general==='cancelada'};
}
async function dbProbe(start){
  const r=await db.query(`SELECT count(*)::int AS conexiones,
    count(*) FILTER(WHERE state='active')::int AS activas,
    count(*) FILTER(WHERE state='idle in transaction')::int AS idle_en_transaccion,
    count(*) FILTER(WHERE wait_event_type='Lock')::int AS esperando_bloqueo
    FROM pg_stat_activity WHERE datname=current_database()`);
  runtime.dbSamples.push({...r.rows[0],offset_ms:performance.now()-start});
}
let report;
try{
  const guard=await guardDb();
  const deployment=await deploymentEvidence();
  const storage=await dbStorageEvidence();
  await provision();
  const fix=await fixture();
  const allowed=new Map();
  const readRoutes=RUTAS_RAILWAY.filter(r=>!RUTAS_RAILWAY.some(x=>x.page===r.path));
  for(const session of runtime.sessions){
    const health=await call(session,'/api/v1/session');
    assert(health.status===200&&health.body?.user_id===session.user_id,
      'La API HTTPS no apunta a la copia P7 con las sesiones creadas');
    const grants=health.body.lab_capabilities;
    assert(Array.isArray(grants),'Capacidades de sesión ausentes');
    const routes=readRoutes.filter(r=>{
      const p=r.path;
      if(p.includes('/inteligencia/'))return grants.includes('inteligencia.leer');
      if(p.includes('/finanzas/'))return grants.includes('finanzas.leer');
      if(p.includes('/inventario/'))return grants.includes('inventario.leer');
      if(p.includes('/produccion/'))return grants.includes('produccion.leer')||grants.includes('ordenes.leer');
      return grants.includes('ordenes.leer');
    });
    assert(routes.length>0,`Perfil ${session.profile} sin rutas autorizadas`);
    allowed.set(session.user_id,routes);
  }
  const firstRoutes=new Map(),unassigned=new Set(runtime.sessions.map(s=>s.user_id));
  for(const route of [...readRoutes].sort((a,b)=>
    runtime.sessions.filter(s=>allowed.get(s.user_id).includes(a)).length-
    runtime.sessions.filter(s=>allowed.get(s.user_id).includes(b)).length)){
    const person=runtime.sessions.find(s=>unassigned.has(s.user_id)&&allowed.get(s.user_id).includes(route));
    assert(person,`Sin actor disponible para primera lectura ${route.path}`);
    firstRoutes.set(person.user_id,route);unassigned.delete(person.user_id);
  }
  const start=performance.now(),startEpoch=Date.now(),deadline=start+300_000;
  const samples=[],writes=[];
  let dbBusy=false,dbPending=Promise.resolve();
  const sampleDb=()=>{if(dbBusy)return;dbBusy=true;
    dbPending=dbProbe(start).catch(e=>runtime.measurementErrors.push(`DB: ${e.code??e.name}`))
      .finally(()=>{dbBusy=false;});};
  const probeTimer=setInterval(sampleDb,5000);
  let rssBusy=false,rssPending=Promise.resolve();
  const sampleRss=()=>{if(rssBusy)return;rssBusy=true;
    rssPending=rssProbe(start).catch(e=>runtime.measurementErrors.push(`RSS: ${e.code??e.name}`))
      .finally(()=>{rssBusy=false;});};
  const rssTimer=setInterval(sampleRss,15_000);
  try{
    sampleDb();await dbPending;
    sampleRss();
    const readers=runtime.sessions.map(async(session,actor)=>{
      let slot=0;
      while(performance.now()<deadline){
        const routes=allowed.get(session.user_id);
        const route=slot===0&&firstRoutes.has(session.user_id)?firstRoutes.get(session.user_id):
          routes[(Math.floor(actor/profiles.length)+slot)%routes.length];
        const response=await call(session,route.path,route.create?{}:undefined);
        samples.push({ruta:route.path,actor,slot,status:response.status,ms:response.ms,
          bytes:response.bytes,error:response.error,offset_ms:performance.now()-start});
        if(route.page&&response.status===201&&response.body?.consulta_id){
          const page=await call(session,`${route.page}?consulta_id=${encodeURIComponent(response.body.consulta_id)}&limit=50`);
          samples.push({ruta:route.page,actor,slot,status:page.status,ms:page.ms,
            bytes:page.bytes,error:page.error,offset_ms:performance.now()-start,
            items:page.body?.items?.length});
        }
        slot++;
        await sleep(Math.min(60_000,Math.max(0,deadline-performance.now())));
      }
    });
    const writer=(async()=>{writes.push(await writeCycle(fix));})();
    await Promise.all([...readers,writer]);
  }finally{clearInterval(probeTimer);clearInterval(rssTimer);await dbPending;await rssPending;}
  const endEpoch=Date.now();
  report={protocolo:{duracion_s:300,actores:20,pausa_ms:60_000,https:true,db:guard.name,
    marca_db:guard.mark,laboratorio_sintetico:guard.lab===lab,
    identidad_produccion:guard.lab_environment==='produccion'&&
      guard.identity_environment==='produccion'&&guard.identity_database===guard.name,
    railway_scope_validado:true,
    project_id:env.P7_PROJECT_ID,environment_id:env.P7_ENVIRONMENT_ID,
    service_id:env.P7_API_SERVICE_ID,host:base.hostname,inicio:new Date(startEpoch).toISOString(),
    fin:new Date(endEpoch).toISOString()},despliegue:deployment,
    volumen:{ordenes:guard.orders,trabajos:guard.works,ups:guard.units,
      eventos_up:guard.unit_events,movimientos:guard.movements,
    primera_orden:guard.first_order,ultima_orden:guard.last_order,almacenamiento:storage},
    sesiones:runtime.sessions.map(s=>({user_id:s.user_id,perfil:s.profile,segundo_factor:s.segundo_factor})),
    muestras:samples,sondeos_db:runtime.dbSamples,rss_api:runtime.rssSamples,escrituras:writes,
    errores_medicion:runtime.measurementErrors};
  report.resumen=Object.fromEntries(RUTAS_RAILWAY.map(r=>{const x=samples.filter(s=>s.ruta===r.path);
    return [r.path,{n:x.length,p95_ms:percentil95(x.map(s=>s.ms)),errores:x.filter(s=>s.status!==(r.create?201:200)).length,
      primera_n:x.filter(s=>s.slot===0).length,
      primera_p95_ms:percentil95(x.filter(s=>s.slot===0).map(s=>s.ms)),presupuesto_ms:r.budget}];}));
  report.fallos=evaluarRailwayCincoMinutos(report);
  report.aprobado=report.fallos.length===0;
  writeFileSync(output,JSON.stringify(report,null,2),{flag:'wx',mode:0o600});
  console.log(JSON.stringify({aprobado:report.aprobado,resumen:report.resumen,fallos:report.fallos,
    resultado:output}));
  if(!report.aprobado)process.exitCode=1;
}finally{await db.end();if(ownerConnected)await ownerIdentity.end();}
