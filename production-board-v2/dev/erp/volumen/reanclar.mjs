// LOS DÍAS, LAS HORAS Y LOS DATOS DE ESTA PRUEBA SON FICTICIOS (David, 2026-12-07). Lo que se mide es la velocidad del
// sistema con la carga de 26 000 órdenes, no el día ni la hora reales: nunca se espera a un día hábil ni a un horario real.
// Con --al-reloj (lo que usan jornada-preparar.sh y jornada-interna.sh) la copia se desplaza para que «ahora», a cualquier
// hora y cualquier día reales, sea las <hora>:00 (por omisión las 9) de un miércoles a viernes de sus datos, justo después
// de su última actividad: así hace 30 días es lunes a miércoles con actividad de régimen y la medición cae en su horario.
// El desplazamiento (días + segundos) queda en la base como reanclar.desfase_s; el arnés lo lee para su reloj ficticio.
// Los timestamptz se desplazan exacto; las columnas date, solo los días enteros (una fila cuya hora cruce la medianoche al
// desplazarse queda con su fecha un día corrida: no cambia la carga que se mide; ninguna restricción CHECK compara una
// fecha con un instante). El desfase vive en la base (ALTER DATABASE … SET): clonar-evidencia no lo copia, así que una
// copia reanclada con --al-reloj no se conserva como origen; cada medición clona el origen y reancla. Reanclar dos veces
// la misma copia es correcto: T se busca en el reloj de los datos (guardado − desfase anterior).
//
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
// Uso: node dev/erp/volumen/reanclar.mjs [--al-reloj [--hora 9] | --semanas N] [--horario 8-20] [-- <script> args…]
//   (sin --semanas ni --al-reloj: las semanas máximas sin pasar de hoy; con --horario, --semanas 0 solo estira)
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {resolverLaboratorio} from '../../../apps/api/src/laboratorio.js';
import {PACIENTE_VOLUMEN} from './comun.mjs';
import {HORARIO_COPIA,densidadFrontera,leerDesfase,leerHorario} from './uso-real.mjs';

const corte=process.argv.indexOf('--');
const args=process.argv.slice(2,corte<0?undefined:corte),siguiente=corte<0?[]:process.argv.slice(corte+1);
const opcion=(nombre,def)=>{const i=args.indexOf(nombre);return i>=0?args[i+1]:def;};
const pedidas=opcion('--semanas',null);
const alReloj=args.includes('--al-reloj'),horaObjetivo=Number(opcion('--hora','9'));
if(alReloj&&pedidas!==null)throw Error('--al-reloj y --semanas son excluyentes');
if(!Number.isInteger(horaObjetivo)||horaObjetivo<0||horaObjetivo>23)throw Error('--hora: entero de 0 a 23');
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
  const desfaseAntes=await leerDesfase(c);
  const antes=await densidadFrontera(c,{labId:config.labId,zona,desfaseS:desfaseAntes});
  let reloj=null;
  if(!alReloj&&semanas<1&&!estirar){console.log(JSON.stringify({reanclar:'sin desplazamiento: la copia termina hace menos de una semana',ultima,frontera:antes}));}
  else{
    if(!alReloj&&semanas>maximas)throw Error(`${semanas} semanas llevarían la última actividad (${ultima}) más allá de ahora − ${MARGEN}; máximo ${maximas}`);
    const inicio=performance.now();
    await c.query('BEGIN');
    try{
      // Zona del laboratorio: sumar días conserva la hora local aunque haya cambio de horario en medio.
      await c.query(`SET LOCAL TIME ZONE '${zona.replaceAll("'","''")}'`);
      await c.query('SET LOCAL session_replication_role = replica');
      await c.query('SET LOCAL statement_timeout = 0');
      // Estiramiento por tramos de la hora local (zona de la transacción); con fin 16 es la identidad.
      await c.query(`CREATE FUNCTION pg_temp.estirar(t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $f$
        SELECT t0.d+make_interval(secs=>CASE WHEN t0.s<28800 THEN t0.s WHEN t0.s<57600 THEN 28800+(t0.s-28800)*${horario.fin-8}/8.0
          ELSE ${horario.fin*3600}+(t0.s-57600)*${24-horario.fin}/8.0 END)
        FROM (SELECT date_trunc('day',t::timestamp) AS d,extract(epoch FROM t::timestamp-date_trunc('day',t::timestamp))::float8 AS s) t0 $f$`);
      // Reloj ficticio: T = primera <hora>:00 de un miércoles a viernes EN EL RELOJ DE LOS DATOS (guardado menos el desfase
      // que ya traiga la copia), al menos una hora después de su última actividad (ya estirada). «Ahora» pasa a ser T:
      // días enteros (conservan la hora local; redondeados para que los segundos queden dentro de ±12 h y las columnas
      // date, que solo se mueven días enteros, se aparten lo menos posible) más segundos.
      let dias=Math.max(0,semanas)*7,segundos=0;
      if(alReloj){
        reloj=(await c.query(`WITH u AS (SELECT pg_temp.estirar($1::timestamptz)+interval '1 hour'-make_interval(secs=>$3::float8) AS u),
            t AS (SELECT (g::date+make_interval(hours=>$2::int))::timestamp::timestamptz AS t FROM u,
              generate_series(date_trunc('day',u.u::timestamp),date_trunc('day',u.u::timestamp)+interval '14 days',interval '1 day') g
              WHERE extract(isodow FROM g) BETWEEN 3 AND 5 AND (g::date+make_interval(hours=>$2::int))::timestamp::timestamptz>=u.u ORDER BY 1 LIMIT 1),
            r AS (SELECT t.t AS t_datos,t.t+make_interval(secs=>$3::float8) AS t_guardado FROM t)
          SELECT r.t_datos::text AS t,r.t_guardado::text AS t_guardado,
            round(extract(epoch FROM now()-r.t_guardado)/86400)::int AS dias FROM r`,[ultima,horaObjetivo,desfaseAntes])).rows[0];
        if(!reloj)throw Error('--al-reloj: no se encontró un miércoles a viernes en las dos semanas siguientes a la última actividad');
        dias=reloj.dias;
        // Segundos: lo que falta, tras los días enteros, para que T llegue exactamente a ahora (negativo si la hora real es
        // anterior a <hora>:00).
        segundos=Number((await c.query(`SELECT extract(epoch FROM now()-($1::timestamptz+make_interval(days=>$2::int)))::float8 AS s`,[reloj.t_guardado,dias])).rows[0].s);
        // Desfase exacto (sin suponer días de 86 400 s): ahora − T guardado, en segundos.
        reloj.avance_s=Number((await c.query('SELECT extract(epoch FROM now()-$1::timestamptz)::float8 AS s',[reloj.t_guardado])).rows[0].s);
        Object.assign(reloj,{hora:horaObjetivo,segundos});
      }
      await c.query("SELECT set_config('reanclar.t0',$1,true),set_config('reanclar.dias',$2,true),set_config('reanclar.ultima',$3,true),set_config('reanclar.segundos',$4,true)",
        [t0,String(dias),ultima,String(segundos)]);
      await c.query(`DO $$
DECLARE r record; t0 timestamptz := current_setting('reanclar.t0')::timestamptz; dias int := current_setting('reanclar.dias')::int;
  segundos float8 := current_setting('reanclar.segundos')::float8;
  ultima timestamptz := current_setting('reanclar.ultima')::timestamptz; sets text; cond text; ref text; n bigint;
BEGIN
 FOR r IN SELECT c.relname,
     array_agg(a.attname::text ORDER BY a.attnum) FILTER (WHERE a.atttypid='timestamptz'::regtype) ts,
     array_agg(a.attname::text ORDER BY a.attnum) FILTER (WHERE a.atttypid='date'::regtype) ds
   FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
   WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname NOT IN ('sessions','schema_migrations','laboratory_context','read_queries','read_query_items','production_board_versions','read_versions','read_version_items','health_changes','innovatech_database_identity',
       -- Marcas inmutables posteriores a repartir.sql (migraciones 100, 101 y 264): solo admiten altas.
       'history_changes','history_change_days','history_new_orders','unit_changes')
   GROUP BY c.relname
 LOOP
   CONTINUE WHEN r.ts IS NULL;
   ref := CASE WHEN 'created_at'=ANY(r.ts) THEN 'created_at' ELSE r.ts[1] END;
   SELECT string_agg(format('%I = pg_temp.estirar(%I + make_interval(days=>%s)) + make_interval(secs=>%s)', x, x, dias, segundos), ', ') INTO sets FROM unnest(r.ts) x;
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
    // Reloj ficticio de la copia: real − desfase. Las semanas enteras no lo cambian (misma hora y mismo día de la semana).
    const desfase=alReloj?desfaseAntes+reloj.avance_s:desfaseAntes;
    if(alReloj){const db=(await c.query('SELECT current_database() AS d')).rows[0].d;
      await c.query(`ALTER DATABASE ${c.escapeIdentifier(db)} SET reanclar.desfase_s = '${desfase.toFixed(3)}'`);}
    console.log(JSON.stringify({reanclar:{semanas:alReloj?null:Math.max(0,semanas),al_reloj:reloj,desfase_s:desfase,horario,t0,ultima_antes:ultima,
      duracion_s:Math.round((performance.now()-inicio)/1000)},
      frontera_antes:antes,frontera_despues:await densidadFrontera(c,{labId:config.labId,zona,horario,desfaseS:desfase})}));
  }
}finally{await c.end();}
if(siguiente.length){
  const run=spawnSync(process.execPath,siguiente,{stdio:'inherit',env:process.env});
  if(run.signal||run.error)console.error(`El comando siguiente no terminó normalmente: ${run.signal??run.error.message}`);
  process.exit(run.status??1);
}
