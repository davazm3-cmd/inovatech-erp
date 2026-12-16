// Lectura incremental de la lista de UP (LIS-30, opción 1, David 2026-12-08). Cada producción se compara con la lectura
// completa (ERP_UNIDADES_VERIFICAR=1): una diferencia en filas, orden o campos lanza y la prueba falla.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner as ownerBase,config,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';
import {listaUnidades,estadisticasUnidadesIncrementales} from '../src/modulos/produccion.js';
import {poolRuntime,dbConLaboratorio} from '../src/conexiones.js';
import {ownerDb} from '../src/config.js';

process.env.ERP_UNIDADES_VERIFICAR='1';
const owner=new pg.Pool(dbConLaboratorio(ownerDb(config),config.labId));
const lab=config.labId,runtime=poolRuntime(config);
after(async()=>{delete process.env.ERP_UNIDADES_VERIFICAR;await runtime.end();await owner.end();await ownerBase.end();});
const leer=async(cfg,aislamiento='REPEATABLE READ')=>{
  const c=await runtime.connect();
  try{await c.query(`BEGIN ISOLATION LEVEL ${aislamiento} READ ONLY`);return (await listaUnidades(c,cfg,30)).rows;}
  finally{await c.query('ROLLBACK');c.release();}
};
const delta=(a,b)=>({completas:b.completas-a.completas,incrementales:b.incrementales-a.incrementales,
  motivos:Object.fromEntries(Object.entries(b.motivos).map(([k,v])=>[k,v-(a.motivos[k]??0)]).filter(([,v])=>v>0))});

test('tras escrituras de UP, orden y trabajo la lista se produce releyendo solo lo marcado e idéntica a la completa',async()=>{
  const cfg={...config},app=await nuevaApp(),http=cliente(app),recepcion=await sesion('recepcion');
  const unidad=randomUUID();
  try{
    const e0=estadisticasUnidadesIncrementales();
    const base=await leer(cfg);assert.ok(base.length);
    assert.deepEqual(delta(e0,estadisticasUnidadesIncrementales()),{completas:1,incrementales:0,motivos:{sin_base:1}});
    // Alta de UP (marca de UP), cambio de su orden (marca de orden) y de la propia UP.
    const orden=await capturarOrden(http,recepcion,{patient:'UP incrementales · SINTÉTICO'});
    await owner.query(`INSERT INTO production_units(laboratory_id,id,code,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,entered_at,status,quality_status,created_by)
      SELECT laboratory_id,$2,'incremental',$3,$4,line_id,route_id,route_version,node_ordinal,station_id,clock_timestamp(),'en_flujo','pendiente',created_by
      FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1`,[lab,unidad,orden.orderId,orden.workIds[0]]);
    const e1=estadisticasUnidadesIncrementales();
    const alta=await leer(cfg);
    assert.equal(alta.length,base.length+1);assert.ok(alta.some(r=>r.unit_id===unidad));
    assert.deepEqual(delta(e1,estadisticasUnidadesIncrementales()),{completas:0,incrementales:1,motivos:{}});
    await owner.query('UPDATE order_admin SET committed_due_date=current_date+21,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,orden.orderId]);
    const e2=estadisticasUnidadesIncrementales();
    const cambio=await leer(cfg);
    assert.equal(cambio.find(r=>r.unit_id===unidad).committed_due_date,(await owner.query("SELECT (current_date+21)::text AS d")).rows[0].d);
    assert.equal(delta(e2,estadisticasUnidadesIncrementales()).incrementales,1);
    await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unidad]);
    const e3=estadisticasUnidadesIncrementales();
    const borrada=await leer(cfg);
    assert.ok(!borrada.some(r=>r.unit_id===unidad));assert.equal(delta(e3,estadisticasUnidadesIncrementales()).incrementales,1);
  }finally{await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unidad]);await app.close();}
});

const insertarUnidad=(id,ordenId,trabajoId,{entregadaHace=null}={})=>owner.query(`INSERT INTO production_units(laboratory_id,id,code,order_id,work_id,
    line_id,route_id,route_version,node_ordinal,station_id,entered_at,status,quality_status,created_by,delivered_at)
  SELECT laboratory_id,$2::uuid,'incremental-'||left($2::uuid::text,8),$3,$4,line_id,route_id,route_version,node_ordinal,station_id,clock_timestamp(),
    CASE WHEN $5::interval IS NULL THEN 'en_flujo' ELSE 'entregada' END,CASE WHEN $5::interval IS NULL THEN 'pendiente' ELSE 'aprobada' END,
    created_by,now()-$5::interval
  FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1`,[lab,id,ordenId,trabajoId,entregadaHace]);

test('una UP entregada sale de la ventana por el paso del tiempo sin marca y la lista incremental la quita',async()=>{
  const app=await nuevaApp(),http=cliente(app),recepcion=await sesion('recepcion'),unidad=randomUUID();
  try{
    const orden=await capturarOrden(http,recepcion,{patient:'UP sale de la ventana · SINTÉTICO'});
    // Las entregadas salen a la medianoche del laboratorio (días completos): una zona cuya medianoche llega en 10 a 11 s
    // (el desfase es de segundos enteros; margen holgado con el equipo cargado). Entregada hace 30 días y 12 h: dentro de la ventana hasta esa medianoche.
    const {zona}=(await owner.query(`SELECT '<X>-'||to_char(interval '24 hours'-((now()+interval '10 seconds') AT TIME ZONE 'UTC')::time,'HH24:MI:SS') AS zona`)).rows[0];
    const cfg={...config,laboratoryTimezone:zona};
    await insertarUnidad(unidad,orden.orderId,orden.workIds[0],{entregadaHace:'30 days 12 hours'});
    const base=await leer(cfg);assert.ok(base.some(r=>r.unit_id===unidad),'dentro de la ventana al tomar la base');
    await new Promise(r=>setTimeout(r,11_500));
    const e0=estadisticasUnidadesIncrementales();
    const despues=await leer(cfg);
    assert.ok(!despues.some(r=>r.unit_id===unidad),'salió de la ventana');
    assert.deepEqual(delta(e0,estadisticasUnidadesIncrementales()),{completas:0,incrementales:1,motivos:{}});
  }finally{await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unidad]);await app.close();}
});

test('commit tardío: una transacción en curso al tomar la base que confirma después se aplica en la siguiente producción',async()=>{
  const cfg={...config},a=await owner.connect();
  const {order_id:ordenId}=(await owner.query(`SELECT order_id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1`,[lab])).rows[0];
  const antes=(await owner.query('SELECT committed_due_date FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,ordenId])).rows[0].committed_due_date;
  try{
    await a.query('BEGIN');
    await a.query('UPDATE order_admin SET committed_due_date=current_date+33,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,ordenId]);
    await leer(cfg);
    await a.query('COMMIT');
    const e0=estadisticasUnidadesIncrementales();
    const filas=await leer(cfg);
    const esperado=(await owner.query('SELECT (current_date+33)::text AS d')).rows[0].d;
    const deLaOrden=filas.filter(r=>r.order_id===ordenId);
    assert.ok(deLaOrden.length);assert.ok(deLaOrden.every(r=>r.committed_due_date===esperado));
    assert.deepEqual(delta(e0,estadisticasUnidadesIncrementales()),{completas:0,incrementales:1,motivos:{}});
  }finally{
    await a.query('ROLLBACK').catch(()=>{});a.release();
    await owner.query('UPDATE order_admin SET committed_due_date=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,ordenId,antes]);
  }
});

test('una transacción con escrituras propias lee incremental (con sus escrituras) pero no deja base; a lo sumo cuatro bases por configuración',async()=>{
  const cfg={...config};
  await leer(cfg);
  // Una marca de orden obliga a producir (si no, la caché acierta y el productor no corre).
  const ordenFlujo=(await owner.query(`SELECT order_id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' ORDER BY unit_number LIMIT 1`,[lab])).rows[0].order_id;
  const marcar=()=>owner.query('UPDATE order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,ordenFlujo]);
  await marcar();
  // Dentro de la transacción con escrituras: cambia la fecha comprometida de esa orden (tabla marcada) y la lista la ve.
  const c=await runtime.connect(),e0=estadisticasUnidadesIncrementales();
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const fecha=(await c.query(`UPDATE order_admin SET committed_due_date=current_date+77,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2
      RETURNING committed_due_date::text AS d`,[lab,ordenFlujo])).rows[0]?.d;
    const filas=(await listaUnidades(c,cfg,30)).rows;
    assert.ok(fecha,'la transacción escribió');assert.ok(filas.some(r=>r.order_id===ordenFlujo&&r.committed_due_date===fecha),'ve su propia escritura');
  }finally{await c.query('ROLLBACK');c.release();}
  assert.deepEqual(delta(e0,estadisticasUnidadesIncrementales()),{completas:0,incrementales:1,motivos:{}});
  // Lo deshecho no quedó como base: la siguiente producción (verificada contra la lectura completa) no lo trae.
  await marcar();
  const e1b=estadisticasUnidadesIncrementales();
  const despues=await leer(cfg);
  const deshecha=(await owner.query("SELECT (current_date+77)::text AS d")).rows[0].d;
  assert.ok(!despues.some(r=>r.order_id===ordenFlujo&&r.committed_due_date===deshecha));
  assert.deepEqual(delta(e1b,estadisticasUnidadesIncrementales()),{completas:0,incrementales:1,motivos:{}});
  // Cinco ventanas distintas: la primera base se expulsa; la quinta y la cuarta siguen.
  for(const dias of [31,32,33,34,35]){
    const c2=await runtime.connect();
    try{await c2.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await listaUnidades(c2,cfg,dias);}finally{await c2.query('ROLLBACK');c2.release();}
  }
  const releer=async dias=>{const c3=await runtime.connect();
    try{await c3.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await listaUnidades(c3,cfg,dias,{detalleEntregadas:false});}finally{await c3.query('ROLLBACK');c3.release();}};
  // Una clave nueva (sin detalle) expulsa otra; marcar y releer la 35 sigue incremental.
  await releer(36);
  await marcar();
  const e1=estadisticasUnidadesIncrementales();
  const c4=await runtime.connect();
  try{await c4.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await listaUnidades(c4,cfg,35);}finally{await c4.query('ROLLBACK');c4.release();}
  assert.equal(delta(e1,estadisticasUnidadesIncrementales()).incrementales,1,'la base reciente sigue');
  const e2=estadisticasUnidadesIncrementales();
  const c5=await runtime.connect();
  try{await c5.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await listaUnidades(c5,cfg,31);}finally{await c5.query('ROLLBACK');c5.release();}
  assert.deepEqual(delta(e2,estadisticasUnidadesIncrementales()).motivos,{sin_base:1},'la base más antigua se expulsó');
});

test('una marca de trabajo relee sus UP; un cambio de catálogo vuelve a la lectura completa',async()=>{
  const cfg={...config};
  await leer(cfg);
  // Una reserva de inventario lleva marca de trabajo (migración 101); un UPDATE sin cambio de valor basta para marcar.
  const reserva=(await owner.query(`SELECT sr.id FROM stock_reservations sr WHERE sr.laboratory_id=$1 AND EXISTS(SELECT 1 FROM production_units pu
    WHERE pu.laboratory_id=sr.laboratory_id AND pu.work_id=sr.work_id AND pu.status='en_flujo') LIMIT 1`,[lab])).rows[0];
  assert.ok(reserva,'la semilla tiene reservas de trabajos con UP en flujo');
  await owner.query('UPDATE stock_reservations SET status=status WHERE laboratory_id=$1 AND id=$2',[lab,reserva.id]);
  const e0=estadisticasUnidadesIncrementales();
  await leer(cfg);
  const d0=delta(e0,estadisticasUnidadesIncrementales());
  assert.deepEqual(d0,{completas:0,incrementales:1,motivos:{}});
  await owner.query('ALTER TABLE production_units SET (fillfactor=100)');
  const e1=estadisticasUnidadesIncrementales();
  await leer(cfg);
  const d1=delta(e1,estadisticasUnidadesIncrementales());
  assert.equal(d1.completas,1);assert.equal(d1.incrementales,0);
  assert.deepEqual(d1.motivos,{catalogo:1});
});

test('una marca global, READ COMMITTED o una base de otra instantánea más nueva vuelven a la lectura completa',async()=>{
  const cfg={...config};
  await leer(cfg);
  const e0=estadisticasUnidadesIncrementales();
  await owner.query("UPDATE dentists SET display_name=display_name WHERE laboratory_id=$1 AND id=(SELECT id FROM dentists WHERE laboratory_id=$1 LIMIT 1)",[lab]);
  await leer(cfg);
  assert.deepEqual(delta(e0,estadisticasUnidadesIncrementales()).motivos,{marca_global:1});
  // READ COMMITTED: completa y no deja base (la siguiente en RR sigue incremental desde la base anterior).
  const e1=estadisticasUnidadesIncrementales();
  await owner.query("UPDATE dentists SET display_name=display_name WHERE laboratory_id=$1 AND id=(SELECT id FROM dentists WHERE laboratory_id=$1 LIMIT 1)",[lab]);
  await leer(cfg,'READ COMMITTED');
  // Fuera de REPEATABLE READ la caché no certifica la fuente y no entrega huella de catálogo: lectura completa.
  assert.deepEqual(delta(e1,estadisticasUnidadesIncrementales()).motivos,{sin_huella:1});
  // Lector con instantánea anterior a la base: completo, y no retrocede la base.
  const viejo=await runtime.connect();
  try{
    await viejo.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await viejo.query('SELECT 1');
    await owner.query(`UPDATE order_admin SET revision=revision+1 WHERE laboratory_id=$1
      AND order_id=(SELECT order_id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1)`,[lab]);
    await leer(cfg);
    const e2=estadisticasUnidadesIncrementales();
    await listaUnidades(viejo,cfg,30);
    // Su reloj y su instantánea son anteriores a la base: cualquiera de las dos guardas la manda a la lectura completa.
    const d2=delta(e2,estadisticasUnidadesIncrementales());
    assert.equal(d2.completas,1);assert.equal(d2.incrementales,0);
    assert.ok(['reloj_anterior','instantanea_anterior'].includes(Object.keys(d2.motivos)[0]),JSON.stringify(d2.motivos));
    const e3=estadisticasUnidadesIncrementales();
    await leer(cfg);
    const d3=delta(e3,estadisticasUnidadesIncrementales());
    assert.equal(d3.completas,0,'la base sigue siendo la más nueva');
  }finally{await viejo.query('ROLLBACK');viejo.release();}
});
