// Operador: comprobación SOLO LECTURA de que una orden es el caso de receta vacía del ensayo ANTES de despacharla.
//   node dev/ensayo-piloto/verificar-orden.mjs --orden <order_id>
// Apta si: un único trabajo; su ítem es «Prótesis total sin receta · ENSAYO SINTÉTICO» (dental-v1/total, removible);
// la versión de receta del catálogo no tiene líneas; en el snapshot del evento su demanda tiene 0 líneas y el aviso
// empty_recipe_detected; y el evento aún no se procesó (0 intentos, sin cuarentena ni publicación). Salida 0 si es apta, 3 si no.
import pg from 'pg';
import {localConfig,ownerDb} from '../../apps/api/src/config.js';
const NAME='Prótesis total sin receta · ENSAYO SINTÉTICO';
const a=process.argv.slice(2),i=a.indexOf('--orden'),order=i>=0?a[i+1]:null;
if(!/^[0-9a-f-]{36}$/.test(order||'')) {console.error('uso: --orden <uuid>');process.exit(2);}
const config=localConfig();const pool=new pg.Pool(ownerDb(config));const c=await pool.connect();const L=config.labId;
let out;
try {
 await c.query('BEGIN READ ONLY');
 const works=(await c.query(`SELECT w.id work_id,cv.display_name,cv.details_schema_version,ci.category,v.catalog_item_id,v.catalog_item_version,
   (SELECT count(*)::int FROM recipes r JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)=(r.laboratory_id,r.catalog_item_id,r.catalog_item_version,r.current_recipe_version)
     WHERE r.laboratory_id=w.laboratory_id AND r.catalog_item_id=v.catalog_item_id AND r.catalog_item_version=v.catalog_item_version) lineas_receta_vigente
  FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(w.laboratory_id,v.catalog_item_id)
  JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(w.laboratory_id,v.catalog_item_id,v.catalog_item_version)
  WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position`,[L,order])).rows;
 const ev=(await c.query(`SELECT id,attempt_count,quarantined_at IS NOT NULL cuarentena,published_at IS NOT NULL publicado,content->'demand' demand
  FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'`,[L,order])).rows;
 const w=works[0],d=ev[0]?.demand?.find(x=>x.work_id===w?.work_id);
 const checks={
  un_solo_trabajo:works.length===1,
  variante_exacta:w?.display_name===NAME&&w?.details_schema_version==='dental-v1/total'&&w?.category==='removible',
  receta_vigente_sin_lineas:w?.lineas_receta_vigente===0,
  un_evento:ev.length===1,
  snapshot_demanda_vacia:!!d&&Array.isArray(d.lines)&&d.lines.length===0&&(d.warnings||[]).includes('empty_recipe_detected'),
  evento_sin_procesar:ev[0]?.attempt_count===0&&!ev[0]?.cuarentena&&!ev[0]?.publicado,
 };
 const apta=Object.values(checks).every(Boolean);
 out={orden:order,apta_para_cuarentena:apta,comprobaciones:checks,trabajos:works.map(x=>({work_id:x.work_id,variante:x.display_name,esquema:x.details_schema_version,categoria:x.category,lineas_receta_vigente:x.lineas_receta_vigente})),
  evento:ev[0]?{id:ev[0].id,intentos:ev[0].attempt_count,cuarentena:ev[0].cuarentena,publicado:ev[0].publicado,demanda:(ev[0].demand||[]).map(x=>({work_id:x.work_id,categoria:x.category,lineas:x.lines?.length??null,avisos:x.warnings||[]}))}:null};
 if(!apta) process.exitCode=3;
} finally {await c.query('ROLLBACK').catch(()=>{});c.release();await pool.end();}
console.log(JSON.stringify(out,null,1));
