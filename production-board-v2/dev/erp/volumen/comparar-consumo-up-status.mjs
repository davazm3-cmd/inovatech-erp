// Diagnóstico aislado de la consulta de UP de Consumo. No modifica el producto ni la base.
// Uso dentro de entorno-prueba.mjs, sobre un clon anual sintético ya marcado:
// node dev/erp/volumen/comparar-consumo-up-status.mjs [--estado activas|todas] [--dias 30]
//   [--q texto] [--directo] [--salida /private/tmp/informe.json]
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {isoText} from '../../../apps/api/src/comun.js';
import {estadoMaterialesSql, proyeccionMaterialValida} from '../../../apps/api/src/dominio/inventarios.js';
import {owner, config} from '../../../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from './comun.mjs';

const args=process.argv.slice(2);
const opcion=(nombre, defecto)=>{const i=args.indexOf(nombre);return i<0?defecto:args[i+1];};
const estado=opcion('--estado','activas'),dias=Number(opcion('--dias','30'));
const busqueda=opcion('--q',null),salida=opcion('--salida',null);
if (!['activas','todas'].includes(estado)||!Number.isInteger(dias)||dias<0||dias>3650||
    busqueda!==null&&busqueda.length>100||salida!==null&&!salida.startsWith('/private/tmp/')) {
  throw new Error('Opciones inválidas: --estado activas|todas --dias 0..3650 --q texto --salida /private/tmp/archivo.json');
}
for (const flag of ['--estado','--dias','--q','--salida']) {
  const i=args.indexOf(flag);
  if (i>=0 && (i===args.length-1||args[i+1].startsWith('--'))) throw new Error(`Falta el valor de ${flag}`);
}
const desconocidas=args.filter((x,i)=>x.startsWith('--')&&!['--estado','--dias','--q','--salida','--directo'].includes(x));
if (desconocidas.length) throw new Error(`Opciones desconocidas: ${desconocidas.join(', ')}`);

// Los campos y filtros reproducen la primera consulta de consumoPorUP en operaciones.js.
const campos=`pu.id,pu.code,pu.order_id,oa.folio,pu.work_id,cv.display_name AS work_name,ci.category,pu.status,pu.quality_status,
  s.id AS station_id,s.code AS station_code,s.label AS station_label,${isoText('pu.delivered_at')} AS delivered_at,
  (SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id)::int AS reworks`;
const origen=`FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
  JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
  JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
  JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
  JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
  WHERE pu.laboratory_id=$1 AND ($2='todas' OR pu.status IN ('en_flujo','lista') OR coalesce(pu.delivered_at,pu.cancelled_at)>transaction_timestamp()-make_interval(days=>$3))
    AND ($4::text IS NULL OR pu.code ILIKE $4 OR oa.folio ILIKE $4 OR cv.display_name ILIKE $4)`;
const columnas=['id','code','order_id','folio','work_id','work_name','category','status','quality_status',
  'station_id','station_code','station_label','delivered_at','reworks'];
const consultas=proyeccionD20=>({
  base:`SELECT ${campos},${estadoMaterialesSql('pu','sr.work_id=pu.work_id',{proyeccionD20})} AS materials_status
    ${origen} ORDER BY pu.unit_number`,
  candidato:`WITH elegibles AS MATERIALIZED (SELECT ${campos},pu.laboratory_id,pu.unit_number ${origen}),
    trabajos AS MATERIALIZED (SELECT DISTINCT laboratory_id,work_id FROM elegibles),
    estados AS MATERIALIZED (SELECT t.laboratory_id,t.work_id,
      ${estadoMaterialesSql('t','sr.work_id=t.work_id',{proyeccionD20})} AS materials_status FROM trabajos t)
    SELECT ${columnas.map(c=>`e.${c}`).join(',')},s.materials_status
    FROM elegibles e JOIN estados s ON (s.laboratory_id,s.work_id)=(e.laboratory_id,e.work_id)
    ORDER BY e.unit_number`,
});

let cliente;
try {
  await exigirBaseDePrueba(owner,config.db.database);
  cliente=await owner.connect();
  await cliente.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await cliente.query("SET LOCAL statement_timeout = '30s'");
  const proyeccionD20=!args.includes('--directo')&&await proyeccionMaterialValida(cliente,config.labId);
  const {base,candidato}=consultas(proyeccionD20);
  const valores=[config.labId,estado,dias,busqueda?`%${busqueda}%`:null];
  const medir=async sql=>{const t=performance.now(),r=await cliente.query(sql,valores);return {ms:performance.now()-t,rows:r.rows};};
  const a1=await medir(base),b=await medir(candidato),a2=await medir(base);
  assert.equal(a1.rows.length,a2.rows.length,'la base cambió dentro de la instantánea');
  assert.deepStrictEqual(a1.rows,a2.rows,'la base cambió dentro de la instantánea');
  assert.equal(a1.rows.length,b.rows.length,'cantidad de UP distinta');
  for(let i=0;i<a1.rows.length;i++) {
    assert.equal(a1.rows[i].id,b.rows[i].id,`orden de UP distinto en posición ${i}`);
    assert.deepStrictEqual(a1.rows[i],b.rows[i],`contenido de UP distinto en posición ${i}`);
  }
  assert.ok(a1.rows.length>0,'clon sin UP: experimento no informativo');
  const plan=async sql=>(await cliente.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`,valores)).rows[0]['QUERY PLAN'][0];
  const planBase=await plan(base),planCandidato=await plan(candidato);
  const trabajos=new Set(a1.rows.map(r=>r.work_id)).size;
  const informe={version:1,alcance:'consulta de UP de Consumo; no mide corte HTTP ni SLA',
    commit:process.env.GIT_COMMIT??null,estado,dias,con_busqueda:!!busqueda,proyeccionD20,
    filas:a1.rows.length,trabajos,ups_adicionales_por_trabajo:a1.rows.length-trabajos,
    paridad_exacta:true,tiempo_cliente_ms:{base_a1:a1.ms,candidato:b.ms,base_a2:a2.ms},
    explain:{base:planBase,candidato:planCandidato}};
  if(salida)writeFileSync(salida,JSON.stringify(informe,null,2));
  else console.log(JSON.stringify(informe,null,2));
} finally {
  if(cliente){try{await cliente.query('ROLLBACK');}finally{cliente.release();}}
  await owner.end();
}
