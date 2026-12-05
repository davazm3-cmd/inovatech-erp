// Reancla la copia anual (plan P7 de uso real §3, sprint 0, tarea 4): desplaza semanas completas hacia hoy el volumen que
// generar.mjs creó y repartir.mjs repartió, para que las fronteras de 30 días que cruza la prueba de uso real vuelvan a caer
// en días de régimen. Semanas completas: cada instante conserva su día de la semana y su hora local. Recorre las mismas
// tablas y columnas que repartir.sql, con sus mismas exclusiones, y solo las filas del volumen (desde t0); la semilla
// anterior no se toca, ni las filas posteriores a la última actividad de la copia (las crean las migraciones al clonarla).
// Con --horario 8-<fin> además estira cada día la actividad de 8:00–16:00 a 8:00–<fin> (plan §2: el laboratorio trabaja de
// 8:00 a 20:00): la hora local se transforma por tramos, 0–8 igual, 8–16 → 8–<fin> y 16–24 → <fin>–24. Es creciente y no
// cambia el día, así que conserva el orden de todos los instantes y las columnas de fecha.
// Después reconstruye las proyecciones de Salud, vacía las cachés de lectura y hace VACUUM ANALYZE.
// No toca disparadores ni guardas: la copia conserva el certificado de unit_change_state y history_change_state
// (comprobarlo con puerta-certificado.mjs antes de medir).
//
// SOLO sobre la copia desechable del arnés (marca «entorno-prueba»), nunca sobre el origen de la evidencia. Para conservar
// una copia reanclada como nuevo origen:
//   node dev/erp/entorno-prueba.mjs --caso <c> --sin-servidores --conservar -- \
//     node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual26000 dev/erp/volumen/reanclar.mjs
// Uso: node dev/erp/volumen/reanclar.mjs [--semanas N] [--horario 8-20] [-- <script> args…]
//   (sin --semanas: las máximas sin pasar de hoy; con --horario, --semanas 0 solo estira)
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {resolverLaboratorio} from '../../../apps/api/src/laboratorio.js';
import {PACIENTE_VOLUMEN} from './comun.mjs';
import {HORARIO_COPIA,densidadFrontera,leerHorario} from './uso-real.mjs';

const corte=process.argv.indexOf('--');
const args=process.argv.slice(2,corte<0?undefined:corte),siguiente=corte<0?[]:process.argv.slice(corte+1);
const opcion=(nombre,def)=>{const i=args.indexOf(nombre);return i>=0?args[i+1]:def;};
const pedidas=opcion('--semanas',null);
const horario=opcion('--horario',null)===null?HORARIO_COPIA:leerHorario(opcion('--horario'));
const estirar=horario.fin!==HORARIO_COPIA.fin;
if(pedidas!==null&&(!/^\d+$/.test(pedidas)||Number(pedidas)<(estirar?0:1)||Number(pedidas)>52))throw Error(`--semanas: entero de ${estirar?0:1} a 52`);
let config=cargarConfig();
if(config.environment!=='desarrollo'||!/_test_/.test(config.db.database))throw Error('solo una base de prueba (APP_ENV=desarrollo, innovatech_erp_local_test_<caso>)');
// Un margen de una hora: ningún instante desplazado queda en el futuro ni pegado a «ahora».
const MARGEN='1 hour';
const c=new pg.Client(ownerDb(config));
await c.connect();
// Sin límite de tiempo en toda la sesión: con la copia recién clonada (fría) la consulta de densidadFrontera, que corre antes de la
// transacción, pasaba de los 10 s del statement_timeout de la conexión y abortaba la preparación (Railway, 2026-12-04, dos veces).
await c.query('SET statement_timeout = 0');
try{
  const marca=(await c.query("SELECT coalesce(shobj_description(oid,'pg_database'),'') AS m FROM pg_database WHERE datname=current_database()")).rows[0].m;
  if(marca!=='entorno-prueba')throw Error(`la base ${config.db.database} no lleva la marca «entorno-prueba»: no se reancla`);
  config=await resolverLaboratorio(c,config);
  const zona=config.laboratoryTimezone;
  // t0 como en repartir.mjs: la primera orden del volumen o su recepción inicial, si fue antes.
  const primeraOrden=(await c.query(`SELECT min(o.submitted_at)::text AS t FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,1)
    WHERE h.patient_reference=$1 AND o.laboratory_id=$2`,[PACIENTE_VOLUMEN,config.labId])).rows[0].t;
  if(!primeraOrden)throw Error('no hay órdenes generadas por el volumen');
  const t0=(await c.query(`SELECT least($2::timestamptz,min(op.created_at))::text AS t
    FROM stock_receptions sr JOIN operations op ON (op.laboratory_id,op.actor_id,op.operation_id)=(sr.laboratory_id,sr.actor_id,sr.operation_id)
    WHERE sr.laboratory_id=$1 AND sr.reference LIKE 'VOL %'`,[config.labId,primeraOrden])).rows[0].t;
  // Última actividad de la copia: el desplazamiento no la puede llevar más allá de ahora − margen.
  const {ultima,maximas}=(await c.query(`SELECT greatest((SELECT max(created_at) FROM operations WHERE laboratory_id=$1),
      (SELECT max(at) FROM production_unit_events WHERE laboratory_id=$1))::text AS ultima,
    floor(extract(epoch FROM now()-interval '${MARGEN}'-greatest((SELECT max(created_at) FROM operations WHERE laboratory_id=$1),
      (SELECT max(at) FROM production_unit_events WHERE laboratory_id=$1)))/604800)::int AS maximas`,[config.labId])).rows[0];
  const semanas=pedidas===null?maximas:Number(pedidas);
  const antes=await densidadFrontera(c,{labId:config.labId,zona});
  if(semanas<1&&!estirar){console.log(JSON.stringify({reanclar:'sin desplazamiento: la copia termina hace menos de una semana',ultima,frontera:antes}));}
  else{
    if(semanas>maximas)throw Error(`${semanas} semanas llevarían la última actividad (${ultima}) más allá de ahora − ${MARGEN}; máximo ${maximas}`);
    const inicio=performance.now();
    await c.query('BEGIN');
    try{
      // Zona del laboratorio: sumar días conserva la hora local aunque haya cambio de horario en medio.
      await c.query(`SET LOCAL TIME ZONE '${zona.replaceAll("'","''")}'`);
      await c.query('SET LOCAL session_replication_role = replica');
      await c.query('SET LOCAL statement_timeout = 0');
      await c.query("SELECT set_config('reanclar.t0',$1,true),set_config('reanclar.dias',$2,true),set_config('reanclar.ultima',$3,true)",[t0,String(Math.max(0,semanas)*7),ultima]);
      // Estiramiento por tramos de la hora local (zona de la transacción); con fin 16 es la identidad.
      await c.query(`CREATE FUNCTION pg_temp.estirar(t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $f$
        SELECT t0.d+make_interval(secs=>CASE WHEN t0.s<28800 THEN t0.s WHEN t0.s<57600 THEN 28800+(t0.s-28800)*${horario.fin-8}/8.0
          ELSE ${horario.fin*3600}+(t0.s-57600)*${24-horario.fin}/8.0 END)
        FROM (SELECT date_trunc('day',t::timestamp) AS d,extract(epoch FROM t::timestamp-date_trunc('day',t::timestamp))::float8 AS s) t0 $f$`);
      await c.query(`DO $$
DECLARE r record; t0 timestamptz := current_setting('reanclar.t0')::timestamptz; dias int := current_setting('reanclar.dias')::int;
  ultima timestamptz := current_setting('reanclar.ultima')::timestamptz; sets text; cond text; ref text; n bigint;
BEGIN
 FOR r IN SELECT c.relname,
     array_agg(a.attname::text ORDER BY a.attnum) FILTER (WHERE a.atttypid='timestamptz'::regtype) ts,
     array_agg(a.attname::text ORDER BY a.attnum) FILTER (WHERE a.atttypid='date'::regtype) ds
   FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
   WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname NOT IN ('sessions','schema_migrations','laboratory_context','read_queries','read_query_items','production_board_versions','read_versions','read_version_items','health_changes','innovatech_database_identity',
       -- Marcas inmutables posteriores a repartir.sql (migraciones 100 y 101): solo admiten altas.
       'history_changes','history_new_orders','unit_changes')
   GROUP BY c.relname
 LOOP
   CONTINUE WHEN r.ts IS NULL;
   ref := CASE WHEN 'created_at'=ANY(r.ts) THEN 'created_at' ELSE r.ts[1] END;
   SELECT string_agg(format('%I = pg_temp.estirar(%I + make_interval(days=>%s))', x, x, dias), ', ') INTO sets FROM unnest(r.ts) x;
   IF r.ds IS NOT NULL THEN
     SELECT sets || ', ' || string_agg(format('%I = CASE WHEN %I >= (%L::timestamptz)::date THEN %I + %s ELSE %I END', d, d, t0, d, dias, d), ', ')
       INTO sets FROM unnest(r.ds) d;
   END IF;
   -- Las filas posteriores a la última actividad de la copia (las crean las migraciones al clonarla) no son del volumen.
   SELECT format('(%s) AND (%I IS NULL OR %I <= %L)', string_agg(format('%I >= %L', x, t0), ' OR '), ref, ref, ultima)
     INTO cond FROM unnest(r.ts) x;
   EXECUTE format('UPDATE public.%I SET %s WHERE %s', r.relname, sets, cond);
   GET DIAGNOSTICS n = ROW_COUNT;
   IF n > 0 THEN RAISE NOTICE '% filas en %', n, r.relname; END IF;
   IF ref='created_at' THEN
     EXECUTE format('SELECT count(*) FROM public.%I WHERE created_at > now()', r.relname) INTO n;
     IF n > 0 THEN RAISE EXCEPTION 'reanclar dejó % filas de % con created_at en el futuro', n, r.relname; END IF;
   END IF;
 END LOOP;
END $$`);
      // Los disparadores ALWAYS de las fuentes marcan cada fila reescrita (unit_changes: una marca por orden, unidad y trabajo).
      // Las marcas se conservan: retirarlas exigía desactivar y reactivar las guardas *_changes_immutable, y eso cambia el
      // xmin de su fila en pg_trigger, que entra en la huella del certificado (migraciones 100 y 101). Con el certificado
      // inválido las cachés de unidades e historial caen siempre a reconstruir por «coverage» (modo degradado; informe de la
      // jornada del 2026-11-19, §13.1). Las marcas de esta transacción son de un solo xid y las cachés se vacían abajo.
      await c.query('SELECT public.health_production_rebuild(),public.health_custody_rebuild(),public.health_material_rebuild()');
      // Cachés de lectura: no se desplazan (repartir.sql las excluye) y guardan resultados calculados con el reloj anterior.
      for(const tabla of ['read_queries','read_versions','production_board_versions'])await c.query(`DELETE FROM public.${tabla} WHERE laboratory_id=$1`,[config.labId]);
      await c.query('COMMIT');
    }catch(e){await c.query('ROLLBACK');throw e;}
    // Fuera de la transacción ya no rige el SET LOCAL: sin plazo, como la preparación de clonar-evidencia.mjs.
    await c.query('SET statement_timeout = 0');
    await c.query('VACUUM ANALYZE');
    console.log(JSON.stringify({reanclar:{semanas:Math.max(0,semanas),horario,t0,ultima_antes:ultima,segundos:Math.round((performance.now()-inicio)/1000)},
      frontera_antes:antes,frontera_despues:await densidadFrontera(c,{labId:config.labId,zona,horario})}));
  }
}finally{await c.end();}
if(siguiente.length){
  const run=spawnSync(process.execPath,siguiente,{stdio:'inherit',env:process.env});
  if(run.signal||run.error)console.error(`El comando siguiente no terminó normalmente: ${run.signal??run.error.message}`);
  process.exit(run.status??1);
}
