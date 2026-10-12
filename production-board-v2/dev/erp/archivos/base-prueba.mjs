import {spawn, spawnSync} from 'node:child_process';
import pg from 'pg';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {APPLICATION_ID,checkDatabaseIdentity,checkRuntimePrivilegeBoundary,readMigrations} from '../../../apps/api/src/database-identity.js';

export async function entornoRecuperacion() {
  const config=cargarConfig();
  if(config.environment!=='desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)
    || !/^inovatech-[a-z0-9-]+$/.test(process.env.ERP_COMPOSE_PROJECT??'') || config.db.host!=='127.0.0.1') {
    throw new Error('RECUPERACION_SOLO_ARNES: base marcada de ejemplo y proyecto Inovatech explícito');
  }
  const containerName=`${process.env.ERP_COMPOSE_PROJECT}-postgres-1`;
  // El contenedor exclusivo de rendimiento puede haberse recreado con docker run,
  // por lo que no depende de etiquetas Compose ni de su filtro de perfiles.
  const r=spawnSync('docker',['inspect',containerName,'--format','{"id":"{{.Id}}","name":"{{.Name}}","running":{{.State.Running}},"ports":{{json .NetworkSettings.Ports}}}'],{encoding:'utf8'});
  if(r.status!==0) throw new Error('Contenedor aislado no disponible');
  const metadata=JSON.parse(r.stdout);
  if(metadata.name!==`/${containerName}` || metadata.running!==true || !/^[a-f0-9]{64}$/.test(metadata.id)
    || !metadata.ports?.['5432/tcp']?.some(x=>x.HostIp==='127.0.0.1' && Number(x.HostPort)===config.db.port)) throw new Error('Contenedor/puerto distinto del entorno');
  const owner=new pg.Client(ownerDb(config));await owner.connect();
  try {
    const mark=(await owner.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0]?.marker;
    if(mark!=='entorno-prueba') throw new Error('RECUPERACION_SOLO_ARNES: falta marca');
    const identity=(await owner.query('SELECT application_id,environment_id,database_name FROM innovatech_database_identity')).rows;
    if(identity.length!==1 || identity[0].application_id!==APPLICATION_ID || identity[0].environment_id!=='desarrollo' || identity[0].database_name!==config.db.database) throw new Error('Identidad de prueba incompatible');
    await checkDatabaseIdentity(owner,config,await readMigrations());
  } catch(e) {await owner.end();throw e;}
  return {config,owner,container:metadata.id};
}
export function procesoDocker(container,args,stdin=false) {
  const p=spawn('docker',['exec',...(stdin?['-i']:[]),container,...args],{stdio:[stdin?'pipe':'ignore','pipe','pipe']});
  let error='';p.stderr.on('data',d=>{error=(error+d).slice(-2000);});
  const completion=new Promise((resolve,reject)=>{p.once('error',reject);p.once('close',code=>code===0?resolve():reject(new Error(`Herramienta de recuperación falló (${code}): ${error}`)));});
  // Registrar inmediatamente un manejador evita rechazos sin atender durante pipeline.
  completion.catch(()=>{});
  return {p,completion};
}
export async function inventarioAdjuntos(client,{storage=null,packageRoot=null}={}) {
  const lab=(await client.query('SELECT id FROM laboratory_context')).rows;
  if(lab.length!==1) throw new Error('Instalación debe tener un laboratorio');
  const external=(await client.query("SELECT to_regclass('public.attachment_objects') IS NOT NULL AS present")).rows[0].present;
  const rows=(await client.query(`SELECT a.laboratory_id::text,a.id::text,a.byte_size,a.sha256,
    octet_length(c.content) AS actual_size,encode(sha256(c.content),'hex') AS actual_sha256
    ${external?',x.storage_target,x.object_key,x.version_id,x.byte_size::text AS object_size,x.sha256 AS object_hash':''}
    FROM attachments a LEFT JOIN attachment_contents c ON (c.laboratory_id,c.attachment_id)=(a.laboratory_id,a.id)
    ${external?'LEFT JOIN attachment_objects x ON (x.laboratory_id,x.attachment_id)=(a.laboratory_id,a.id)':''}
    WHERE a.laboratory_id=$1 ORDER BY a.id`,[lab[0].id])).rows;
  const result=[];
  for(const a of rows) {
    if(a.actual_size!==null && (a.byte_size!==a.actual_size || a.sha256!==a.actual_sha256))throw new Error('ADJUNTO_INCONSISTENTE: bytea original');
    const item={laboratory_id:a.laboratory_id,id:a.id,byte_size:a.byte_size,sha256:a.sha256,storage:'bytea',object:null};
    if(a.object_key) {
      if(!storage)throw new Error('OBJETOS_NO_INTEGRADOS: proporcionar FS privado con versiones exactas');
      if(a.object_size!==String(a.byte_size) || a.object_hash!==a.sha256)throw new Error('ADJUNTO_INCONSISTENTE: localizador');
      const locator={laboratory_id:a.laboratory_id,storage_target:a.storage_target,object_key:a.object_key,version_id:a.version_id,byte_size:a.object_size,sha256:a.object_hash};
      const content=await storage.get(locator);
      const path=`objects/${a.laboratory_id}/${a.id}/${a.sha256}.bin`;
      if(packageRoot) {await mkdir(dirname(resolve(packageRoot,path)),{recursive:true,mode:0o700});await writeFile(resolve(packageRoot,path),content,{flag:'wx',mode:0o600});}
      item.storage='object';item.object={path,storage_target:a.storage_target,object_key:a.object_key,version_id:a.version_id,byte_size:a.byte_size,sha256:a.sha256};
    } else if(a.actual_size===null)throw new Error('ADJUNTO_INCONSISTENTE: contenido ausente');
    result.push(item);
  }
  return result;
}
export async function contarFuentes(client) {
  const laboratories=(await client.query('SELECT id FROM laboratory_context')).rows;
  if(laboratories.length!==1) throw new Error('Instalación debe tener un laboratorio');
  const laboratory_id=laboratories[0].id,counts={};
  // Lista cerrada del código, nunca nombres de tabla del manifiesto ni del navegador.
  for(const table of ['orders','works','production_units','business_events','audit_entries']) {
    counts[table]=(await client.query(`SELECT count(*)::text AS count FROM public.${table} WHERE laboratory_id=$1`,[laboratory_id])).rows[0].count;
  }
  return {laboratory_id,counts};
}
export {pg,ownerDb,checkDatabaseIdentity,checkRuntimePrivilegeBoundary,readMigrations};
