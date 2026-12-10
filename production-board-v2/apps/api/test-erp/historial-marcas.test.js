import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner as ownerBase,config,nuevaApp,cliente,sesion,capturarOrden,USERS} from './helpers.js';
import {crearCacheLectura} from '../src/dominio/salud-cache.js';
import {leerHistorial} from '../src/modulos/produccion.js';
import {estadisticasHistorialPorDias} from '../src/dominio/historial-por-dias.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime,dbConLaboratorio} from '../src/conexiones.js';
import {ownerDb} from '../src/config.js';
import pg from 'pg';

// Desde la 249 `health_changes`, `history_changes` y `unit_changes` tienen RLS: la caché de Salud solo reutiliza si la sesión lleva el laboratorio
// (como el pool de la API). El propietario de esta suite lo lleva fijado; bypasea RLS igual, así que lo medido es la misma lógica de reutilización.
const owner=new pg.Pool(dbConLaboratorio(ownerDb(config),config.labId));
after(async()=>{await owner.end();await ownerBase.end();});

test('Historial conserva sólo instantáneas sin cambios en sus fuentes',async()=>{
  let productores=0;
  const cache=crearCacheLectura({fuente:'historial',calcular:async c=>{
    productores++;
    return (await c.query('SELECT id,code,label FROM stations WHERE laboratory_id=$1 ORDER BY code',[config.labId])).rows;
  }});
  const ctx={lab:config.labId,tz:config.laboratoryTimezone,hoy:'2026-10-12',dias:30};
  const leer=async()=>{
    const c=await owner.connect();
    try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');return await cache(c,ctx);}
    finally {await c.query('ROLLBACK');c.release();}
  };
  const marcas=async()=>Number((await owner.query('SELECT count(*)::int AS n FROM history_changes WHERE laboratory_id=$1',[config.labId])).rows[0].n);
  const historial=async()=>{
    const c=await owner.connect();let canonicas=0;
    const observado={query:(...args)=>{
      if(typeof args[0]==='string'&&args[0].includes('::int AS wip'))canonicas++;
      return c.query(...args);
    }};
    try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      return {data:await leerHistorial(observado,config,{query:{dias:30}},null),canonicas};
    } finally {await c.query('ROLLBACK');c.release();}
  };
  const original=await leer();
  const historiaInicial=await historial();
  assert.equal(historiaInicial.canonicas,1);
  let historiaTrasEstacion;
  assert.ok(original.length>1);
  assert.equal((await owner.query('SELECT public.history_change_valid() AS valid')).rows[0].valid,true);
  assert.equal((await owner.query("SELECT has_function_privilege('innovatech_api','public.history_change_rebuild()','EXECUTE') AS allowed")).rows[0].allowed,false);
  const inicial=await marcas();

  // La captura pública crea cartera pendiente y sus proyecciones de inventario,
  // pero no altera eventos, UP entregadas ni las series de Historial.
  const app=await nuevaApp();
  try {
    const http=cliente(app);
    const sesiones=await Promise.all(Array.from({length:3},()=>sesion('recepcion')));
    const capturas=await Promise.all(sesiones.map((s,i)=>capturarOrden(http,s,{patient:`Captura paralela ${i} · SINTÉTICO`})));
    assert.equal(new Set(capturas.map(x=>x.orderId)).size,3);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM history_new_orders')).rows[0].n,0,
      'ningún alta concurrente deja marcador después del COMMIT');
    const respuesta=await http.get(await sesion('admin'),'/api/v1/produccion/historial?dias=30');
    assert.equal(respuesta.status,200,JSON.stringify(respuesta.body));
    assert.deepEqual(respuesta.body,historiaInicial.data,'HTTP de Historial conserva el JSON canónico');
  }
  finally {await app.close();}
  assert.equal(await marcas(),inicial);
  assert.deepEqual(await leer(),original);
  assert.equal(productores,1,'captura pendiente reutiliza Historial');
  assert.deepEqual((await historial()).data,historiaInicial.data);
  assert.equal((await historial()).canonicas,0,'captura pendiente no recalcula SQL de Historial');

  const station=original[0];
  const writer=await owner.connect();
  try {
    await writer.query('BEGIN');
    await writer.query('UPDATE stations SET label=label||$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,station.id,' · rollback']);
    await writer.query('ROLLBACK');
    assert.equal(await marcas(),inicial);
    assert.deepEqual(await leer(),original);
    assert.equal(productores,1,'rollback conserva la entrada');

    await writer.query("UPDATE stations SET code=code||'_t',revision=revision+1 WHERE laboratory_id=$1 AND id=$2",[config.labId,station.id]);
    assert.equal(await marcas(),inicial+1);
    assert.notDeepEqual(await leer(),original);
    assert.equal(productores,2,'un cambio de fuente visible recalcula');
    historiaTrasEstacion=await historial();
    assert.equal(historiaTrasEstacion.canonicas,1,'cambio de estación recalcula SQL real de Historial');
  } finally {await writer.query('ROLLBACK');writer.release();}

  // Dos xids de distintas estaciones confirman en orden inverso.
  const early=await owner.connect(),later=await owner.connect();
  try {
    await early.query('BEGIN');
    await early.query('UPDATE stations SET label=label||$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,original[0].id,' · temprano']);
    await later.query('UPDATE stations SET label=label||$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,original[1].id,' · posterior']);
    const antes=await leer();
    assert.equal(productores,3);
    await early.query('COMMIT');
    const despues=await leer();
    assert.notDeepEqual(despues,antes);
    assert.equal(productores,4,'commit tardío de xid anterior no comparte datos futuros');
  } finally {await early.query('ROLLBACK');await later.query('ROLLBACK');early.release();later.release();}

  // Un productor deshabilitado invalida la huella aunque no exista marca nueva.
  await owner.query('ALTER TABLE stations DISABLE TRIGGER history_record_change');
  try {
    assert.equal((await owner.query('SELECT public.history_change_valid() AS valid')).rows[0].valid,false);
    await assert.rejects(owner.query('SELECT public.history_change_rebuild()'),/Productores de Historial incompletos/);
    const expected=(await owner.query('SELECT id,code,label FROM stations WHERE laboratory_id=$1 ORDER BY code',[config.labId])).rows;
    assert.deepEqual(await leer(),expected);
    assert.equal(productores,5,'sin cobertura usa cálculo canónico');
    const real=await historial();
    assert.equal(real.canonicas,1,'la guarda ausente usa SQL canónico');
    assert.deepEqual(real.data,historiaTrasEstacion.data,'Historial con marca equivale al cálculo canónico');
  } finally {
    await owner.query('ALTER TABLE stations ENABLE ALWAYS TRIGGER history_record_change');
    await owner.query('SELECT public.history_change_rebuild()');
  }

  await owner.query('ALTER TABLE history_changes RENAME TO history_changes_missing');
  try {
    const prev=productores;
    assert.deepEqual(await leer(),(await owner.query('SELECT id,code,label FROM stations WHERE laboratory_id=$1 ORDER BY code',[config.labId])).rows);
    assert.equal(productores,prev+1,'sin tabla de marcas calcula canónico');
  } finally {await owner.query('ALTER TABLE history_changes_missing RENAME TO history_changes');}

  await owner.query('ALTER FUNCTION public.history_change_valid() RENAME TO history_change_valid_missing');
  try {
    const prev=productores;
    assert.deepEqual(await leer(),(await owner.query('SELECT id,code,label FROM stations WHERE laboratory_id=$1 ORDER BY code',[config.labId])).rows);
    assert.equal(productores,prev+1,'sin función de validez calcula canónico');
  } finally {await owner.query('ALTER FUNCTION public.history_change_valid_missing() RENAME TO history_change_valid');}
});

test('las demás fuentes canónicas invalidan Historial y conservan su resultado',async()=>{
  let productores=0;
  const cache=crearCacheLectura({fuente:'historial',calcular:async c=>{
    productores++;
    return leerHistorial(c,config,{query:{dias:30}},null);
  }});
  const ctx={lab:config.labId,tz:config.laboratoryTimezone,dias:30};
  let marcasPrevias=Number((await owner.query('SELECT count(*)::int AS n FROM history_changes WHERE laboratory_id=$1',[config.labId])).rows[0].n);
  const leer=async()=>{
    const c=await owner.connect();
    try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');return await cache(c,ctx);}
    finally {await c.query('ROLLBACK');c.release();}
  };
  const comprobar=async(label,anterior)=>{
    assert.equal((await owner.query('SELECT public.history_change_valid() AS valid')).rows[0].valid,true,`${label}: guarda válida`);
    const marcas=Number((await owner.query('SELECT count(*)::int AS n FROM history_changes WHERE laboratory_id=$1',[config.labId])).rows[0].n);
    assert.equal(marcas,++marcasPrevias,`${label}: una marca confirmada`);
    const actual=await leer();
    assert.equal(productores,anterior+1,`${label}: nueva marca exige productor`);
    return actual;
  };
  let anterior=await leer();
  assert.equal(productores,1);

  const nc=(await owner.query(`SELECT unit_id,order_id,station_id,detected_by,operation_id FROM nonconformities
    WHERE laboratory_id=$1 LIMIT 1`,[config.labId])).rows[0];
  assert.ok(nc,'la semilla debe contener una no conformidad');
  await owner.query(`INSERT INTO nonconformities(laboratory_id,id,unit_id,order_id,severity,description,station_id,detected_by,operation_id)
    VALUES($1,$2,$3,$4,'menor','Marca Historial · SINTÉTICO',$5,$6,$7)`,
    [config.labId,randomUUID(),nc.unit_id,nc.order_id,nc.station_id,nc.detected_by,nc.operation_id]);
  let actual=await comprobar('no conformidad',productores);
  assert.equal(actual.days.at(-1).nonconformities,anterior.days.at(-1).nonconformities+1);
  anterior=actual;

  const rw=(await owner.query(`SELECT unit_id,order_id,station_id,created_by,operation_id FROM reworks
    WHERE laboratory_id=$1 LIMIT 1`,[config.labId])).rows[0];
  assert.ok(rw,'la semilla debe contener un retrabajo');
  await owner.query(`INSERT INTO reworks(laboratory_id,id,unit_id,order_id,origin,reason,station_id,created_by,operation_id)
    VALUES($1,$2,$3,$4,'inspeccion','Marca Historial · SINTÉTICO',$5,$6,$7)`,
    [config.labId,randomUUID(),rw.unit_id,rw.order_id,rw.station_id,rw.created_by,rw.operation_id]);
  actual=await comprobar('retrabajo',productores);
  assert.equal(actual.days.at(-1).reworks,anterior.days.at(-1).reworks+1);
  anterior=actual;

  const up=(await owner.query(`SELECT id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1`,[config.labId])).rows[0];
  assert.ok(up,'la semilla debe contener una UP abierta');
  await owner.query('UPDATE production_units SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,up.id]);
  actual=await comprobar('UP',productores);
  assert.deepEqual(actual,anterior,'la revisión de UP marca aunque la serie no cambie');

  await owner.query(`INSERT INTO production_unit_events(laboratory_id,id,unit_id,seq,type,actor_id)
    SELECT $1,$2,$3,coalesce(max(seq),0)+1,'lista',$4 FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$3`,
    [config.labId,randomUUID(),up.id,USERS.admin]);
  anterior=actual;
  actual=await comprobar('evento',productores);
  assert.equal(actual.days.at(-1).completed,anterior.days.at(-1).completed+1);

  const entrega=(await owner.query(`SELECT oa.order_id,oa.committed_due_date FROM order_admin oa
    JOIN production_units pu ON (pu.laboratory_id,pu.order_id)=(oa.laboratory_id,oa.order_id)
    WHERE oa.laboratory_id=$1 AND pu.delivered_at IS NOT NULL LIMIT 1`,[config.labId])).rows[0];
  assert.ok(entrega,'la semilla debe contener una orden con UP entregada');
  await owner.query(`UPDATE order_admin SET committed_due_date=coalesce(committed_due_date,current_date)+1,revision=revision+1
    WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,entrega.order_id]);
  const ultimo=await comprobar('fecha comprometida de entregada',productores);
  await owner.query('ALTER TABLE order_admin DISABLE TRIGGER history_record_change');
  try {
    assert.equal((await owner.query('SELECT public.history_change_valid() AS valid')).rows[0].valid,false);
    assert.deepEqual(await leer(),ultimo,'todas las mutaciones conservan el resultado canónico');
  } finally {
    await owner.query('ALTER TABLE order_admin ENABLE ALWAYS TRIGGER history_record_change');
    await owner.query('SELECT public.history_change_rebuild()');
  }
});

test('la marca de fuente respeta la caducidad exacta de la ventana temporal',async()=>{
  let productores=0;
  const cache=crearCacheLectura({fuente:'historial',vigencia:r=>r.vence,vigenciaDesde:r=>r.desde,
    calcular:async(_c,ctx)=>{
      productores++;
      return ctx.ahora<100?{valor:'antes',desde:-Infinity,vence:100}:{valor:'después',desde:100,vence:Infinity};
    }});
  const c=await owner.connect();
  const ctx={lab:config.labId,tz:config.laboratoryTimezone,dias:30,hoy:'2026-10-12'};
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.equal((await cache(c,{...ctx,ahora:99})).valor,'antes');
    assert.equal((await cache(c,{...ctx,ahora:99.5})).valor,'antes');
    assert.equal(productores,1);
    assert.equal((await cache(c,{...ctx,ahora:100})).valor,'después');
    assert.equal(productores,2,'la frontera no comparte datos vencidos');
    assert.equal((await cache(c,{...ctx,ahora:99})).valor,'antes');
  } finally {await c.query('ROLLBACK');c.release();}
});

test('sin SELECT sobre la marca el runtime calcula canónicamente',async()=>{
  const runtime=poolRuntime(config);let productores=0;
  const cache=crearCacheLectura({fuente:'historial',calcular:async c=>{
    productores++;
    return (await c.query('SELECT count(*)::int AS n FROM stations WHERE laboratory_id=$1',[config.labId])).rows[0].n;
  }});
  await owner.query('REVOKE SELECT ON public.history_changes FROM innovatech_api');
  try {
    const c=await runtime.connect();
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const ctx={lab:config.labId,tz:config.laboratoryTimezone,dias:30};
      const primero=await cache(c,ctx);
      assert.equal(await cache(c,ctx),primero);
      assert.equal(productores,2,'sin permiso no se reutiliza una fuente no verificable');
    } finally {await c.query('ROLLBACK');c.release();}
  } finally {
    await owner.query('GRANT SELECT ON public.history_changes TO innovatech_api');
    await runtime.end();
  }
});

test('un error SQL entre preflight y versión conserva RR y calcula canónicamente',async()=>{
  let productores=0,inyectado=false;
  const cache=crearCacheLectura({fuente:'historial',calcular:async c=>{
    productores++;
    return (await c.query('SELECT count(*)::int AS n FROM stations WHERE laboratory_id=$1',[config.labId])).rows[0].n;
  }});
  const c=await owner.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const observado={query:(sql,...params)=>{
      if(!inyectado&&typeof sql==='string'&&sql.includes('public.history_change_valid() AS completa')){
        inyectado=true;
        // Produce un 42P01 real en la subtransacción después del preflight.
        return c.query('SELECT * FROM public.history_marker_absent_for_test');
      }
      return c.query(sql,...params);
    }};
    const ctx={lab:config.labId,tz:config.laboratoryTimezone,dias:30};
    const primero=await cache(observado,ctx);
    assert.equal(inyectado,true);
    assert.equal(productores,1,'el cálculo canónico responde a la primera petición');
    assert.equal((await c.query('SELECT 1 AS vivo')).rows[0].vivo,1,'SAVEPOINT recupera la RR abortada');
    assert.equal(await cache(observado,ctx),primero);
    assert.equal(productores,2,'el fallback no publica una entrada sin marca verificable');
    assert.equal(await cache(observado,ctx),primero);
    assert.equal(productores,2,'la siguiente evaluación válida sí comparte Historial');
  } finally {await c.query('ROLLBACK');c.release();}
});

test('un error del productor no se interpreta como ausencia de marca',async()=>{
  let productores=0;
  const cache=crearCacheLectura({fuente:'historial',calcular:async c=>{
    productores++;
    return c.query('SELECT * FROM public.historial_productor_absent_for_test');
  }});
  const c=await owner.connect();
  try {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await assert.rejects(cache(c,{lab:config.labId,tz:config.laboratoryTimezone,dias:30}),e=>e.code==='42P01');
    assert.equal(productores,1,'el productor se ejecuta una sola vez');
    assert.equal((await c.query('SELECT 1 AS vivo')).rows[0].vivo,1,'el SAVEPOINT recupera la RR');
  } finally {await c.query('ROLLBACK');c.release();}
});

test('la corrección de fecha no pierde un commit posterior al entregar una UP',async()=>{
  // Fixture propia: no modifica una UP de la semilla ni conserva reservas
  // incompatibles con su entrega. La orden permanece sin incorporar y sin
  // eventos/materiales; su UP de ensayo se elimina con los triggers activos.
  const app=await nuevaApp();
  const http=cliente(app),recepcion=await sesion('recepcion');
  try {
  const propia=await capturarOrden(http,recepcion,{patient:'Carrera Historial · SINTÉTICO'});
  const unitId=randomUUID();
  const inserted=await owner.query(`INSERT INTO production_units(laboratory_id,id,code,order_id,work_id,line_id,route_id,route_version,
    node_ordinal,station_id,entered_at,status,quality_status,created_by)
    SELECT laboratory_id,$2,'fixture',$3,$4,line_id,route_id,route_version,node_ordinal,station_id,
      clock_timestamp()-interval '1 day','en_flujo','pendiente',created_by
    FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1`,[config.labId,unitId,propia.orderId,propia.workIds[0]]);
  assert.equal(inserted.rowCount,1);
  const fila={unit_id:unitId,order_id:propia.orderId,fecha_original:null};
  await owner.query(`UPDATE order_admin SET committed_due_date=current_date+30,revision=revision+1
    WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,fila.order_id]);
  const a=await owner.connect(),b=await owner.connect();
  const leer=async cfg=>{
    const c=await owner.connect();
    try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      return await leerHistorial(c,cfg,{query:{dias:30}},null);
    } finally {await c.query('ROLLBACK');c.release();}
  };
  try {
    await a.query('BEGIN');
    await a.query(`UPDATE order_admin SET committed_due_date=current_date-30,revision=revision+1
      WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,fila.order_id]);
    await b.query('BEGIN');
    await b.query(`UPDATE production_units SET status='entregada',quality_status='aprobada',delivered_at=clock_timestamp(),revision=revision+1
      WHERE laboratory_id=$1 AND id=$2`,[config.labId,fila.unit_id]);
    await b.query('COMMIT');
    const antes=await leer(config);
    await a.query('COMMIT');
    const despues=await leer(config);
    const canonico=await leer({...config});
    const dia=(await owner.query(`SELECT (delivered_at AT TIME ZONE $3)::date::text AS dia FROM production_units
      WHERE laboratory_id=$1 AND id=$2`,[config.labId,fila.unit_id,config.laboratoryTimezone])).rows[0].dia;
    const antesDia=antes.days.find(d=>d.day===dia),despuesDia=despues.days.find(d=>d.day===dia);
    assert.ok(antesDia&&despuesDia,'la entrega aparece en la ventana de Historial');
    assert.equal(antesDia.delivered_on_time,despuesDia.delivered_on_time+1,
      'sólo el cambio confirmado de fecha modifica on_time');
    assert.deepEqual(despues,canonico,'la caché comparte sólo el resultado de la instantánea correcta');
  } finally {
    await a.query('ROLLBACK');await b.query('ROLLBACK');a.release();b.release();
    await owner.query(`UPDATE order_admin SET committed_due_date=$3,revision=revision+1
      WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,fila.order_id,fila.fecha_original]);
    await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId]);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0].n,0);
    const audit=await auditarInventario(owner,{labId:config.labId});
    assert.equal(audit.ok,true,JSON.stringify(audit.checks.filter(x=>x.level==='error'&&x.failures)));
  }
  } finally {await app.close();}
});

test('el marcador de nueva orden se consume, se protege y exige productor automático',async()=>{
  const privilegios=(await owner.query(`SELECT
    has_table_privilege('innovatech_api','public.history_new_orders','SELECT') AS lee,
    has_table_privilege('innovatech_api','public.history_new_orders','INSERT') AS escribe,
    has_function_privilege('innovatech_api','public.history_new_order_mark()','EXECUTE') AS ejecuta`)).rows[0];
  assert.deepEqual(privilegios,{lee:false,escribe:false,ejecuta:false});
  const nueva=randomUUID();
  const c=await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id)
      SELECT laboratory_id,$2,captured_by,submitted_by,contract_version,customer_id,capture_context_id
      FROM orders WHERE laboratory_id=$1 LIMIT 1`,[config.labId,nueva]);
    assert.equal((await c.query('SELECT count(*)::int AS n FROM history_new_orders')).rows[0].n,0);
    const marcas=(await c.query(`SELECT count(*)::int AS n FROM history_changes WHERE laboratory_id=$1
      AND transaction_id=pg_current_xact_id()`,[config.labId])).rows[0].n;
    assert.equal(marcas,0,'alta automática no altera Historial');
    await c.query('DELETE FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,nueva]);
    await c.query('INSERT INTO order_admin(laboratory_id,order_id) VALUES($1,$2)',[config.labId,nueva]);
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM history_changes WHERE laboratory_id=$1
      AND transaction_id=pg_current_xact_id()`,[config.labId])).rows[0].n,1,'admin agregado a orden preexistente sí marca');
  } finally {await c.query('ROLLBACK');c.release();}
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM history_new_orders')).rows[0].n,0);

  const remanente=await owner.connect();
  try {
    await remanente.query('BEGIN');
    await remanente.query(`INSERT INTO history_new_orders VALUES($1,$2,pg_postmaster_start_time(),pg_current_xact_id())`,
      [config.labId,randomUUID()]);
    assert.equal((await remanente.query('SELECT public.history_change_valid() AS valid')).rows[0].valid,false);
    await assert.rejects(remanente.query('SELECT public.history_change_rebuild()'),/Marcadores de orden nueva sin consumir/);
  } finally {await remanente.query('ROLLBACK');remanente.release();}

  await owner.query('ALTER TABLE orders DISABLE TRIGGER history_new_order_mark');
  try {
    assert.equal((await owner.query('SELECT public.history_change_valid() AS valid')).rows[0].valid,false);
    await assert.rejects(owner.query('SELECT public.history_change_rebuild()'),/Productores de Historial incompletos/);
  } finally {
    await owner.query('ALTER TABLE orders ENABLE ALWAYS TRIGGER history_new_order_mark');
    await owner.query('SELECT public.history_change_rebuild()');
  }

  await owner.query('ALTER TABLE orders DISABLE TRIGGER order_admin_on_insert');
  try {
    const c=await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id)
        SELECT laboratory_id,$2,captured_by,submitted_by,contract_version,customer_id,capture_context_id
        FROM orders WHERE laboratory_id=$1 LIMIT 1`,[config.labId,randomUUID()]);
      await assert.rejects(c.query('COMMIT'),/Alta de orden sin order_admin automático/);
    } finally {await c.query('ROLLBACK');c.release();}
  } finally {
    await owner.query('ALTER TABLE orders ENABLE TRIGGER order_admin_on_insert');
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM history_new_orders')).rows[0].n,0);
  }
});

// 2026-12-07: todas las ventanas del historial son de días completos del laboratorio (hoy y los dias−1 anteriores). El flujo
// por estación cuenta un evento de las 00:01 de hoy−29 y no uno de las 23:59 de hoy−30, y sin escrituras el historial no se
// recalcula al pasar el tiempo (antes vencía cada vez que un evento salía de la ventana por instante).
test('historial: ventana de días completos y sin recálculo por el paso del tiempo',async()=>{
  const tz=config.laboratoryTimezone;
  const {hoy}=(await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS hoy',[tz])).rows[0];
  const unit=(await owner.query("SELECT id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' ORDER BY unit_number LIMIT 1",[config.labId])).rows[0];
  const estacion=(await owner.query('SELECT id,code FROM stations WHERE laboratory_id=$1 AND active ORDER BY ordinal,code LIMIT 1',[config.labId])).rows[0];
  assert.ok(unit&&estacion);
  const insertar=async(local)=>(await owner.query(`INSERT INTO production_unit_events(laboratory_id,id,unit_id,seq,type,at,actor_id,to_station_id)
    SELECT $1,gen_random_uuid(),$2,coalesce(max(seq),0)+1,'entrada',($4::timestamp AT TIME ZONE $5),$3,$6
    FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 RETURNING id`,[config.labId,unit.id,USERS.admin,local,tz,estacion.id])).rows[0].id;
  const dentro=`${(await owner.query("SELECT ($1::date-29)::text AS d",[hoy])).rows[0].d} 00:01`;
  const fuera=`${(await owner.query("SELECT ($1::date-30)::text AS d",[hoy])).rows[0].d} 23:59`;
  const ids=[await insertar(dentro),await insertar(fuera)];
  try {
    let canonicas=0;
    const leer=async()=>{
      const c=await owner.connect();
      const observado={query:(...args)=>{if(typeof args[0]==='string'&&args[0].includes('::int AS wip'))canonicas++;return c.query(...args);}};
      try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');return await leerHistorial(observado,config,{query:{dias:30}},null);}
      finally {await c.query('ROLLBACK');c.release();}
    };
    const h=await leer();
    const primerDia=(await owner.query("SELECT ($1::date-29)::text AS d",[hoy])).rows[0].d;
    assert.ok(h.station_flow.every(r=>r.day>=primerDia),'ningún día anterior a hoy−29 en el flujo por estación');
    assert.ok(h.station_flow.some(r=>r.day===primerDia&&r.code===estacion.code&&r.type==='entrada'),'el evento de las 00:01 de hoy−29 cuenta');
    assert.deepEqual(h.days.map(d=>d.day)[0],primerDia,'misma ventana que la serie por día');
    const n=canonicas;
    assert.ok(n>0,'la primera lectura tras la escritura calcula el historial');
    const producciones=()=>{const e=estadisticasHistorialPorDias();return e.completas+e.incrementales;};
    const p=producciones();
    await new Promise(r=>setTimeout(r,1500));
    await leer();
    assert.equal(canonicas,n,'sin escrituras, el paso del tiempo no recalcula el historial');
    assert.equal(producciones(),p,'ni siquiera el día de hoy');
  } finally {
    await borrarEventos(ids);
  }
});
async function borrarEventos(ids){
  const c=await owner.connect();
  try {
    await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
    await c.query('DELETE FROM production_unit_events WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,ids]);
    await c.query('COMMIT');
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
}
