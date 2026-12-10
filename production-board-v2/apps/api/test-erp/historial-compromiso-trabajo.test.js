// LIS-30 sprint 5 (265): la puntualidad del Historial usa el compromiso del trabajo (work_admin) en las órdenes captura-v1 y
// el de la orden en las demás, según orders.capture_schema. Las dos tablas son fuentes de Historial: corregir la fecha
// prometida de un trabajo marca desde su primera entrega y el lector vuelve a leer los días cerrados. Con
// ERP_HISTORIAL_VERIFICAR cada lectura se compara con la de una pieza. Datos de la semilla; toda escritura se deshace.
import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {config} from './helpers.js';
import {owner as ownerBase} from './helpers.js';
import {leerHistorial} from '../src/modulos/produccion.js';
import {estadisticasHistorialPorDias} from '../src/dominio/historial-por-dias.js';
import {dbConLaboratorio} from '../src/conexiones.js';
import {ownerDb} from '../src/config.js';

const owner=new pg.Pool(dbConLaboratorio(ownerDb(config),config.labId));
const lab=config.labId;
before(()=>{process.env.ERP_HISTORIAL_VERIFICAR='1';});
after(async()=>{delete process.env.ERP_HISTORIAL_VERIFICAR;await owner.end();await ownerBase.end();});

const desde=async c=>(await c.query(`SELECT since::text FROM history_change_days WHERE laboratory_id=$1
  AND transaction_id=pg_current_xact_id() ORDER BY since`,[lab])).rows.map(r=>r.since);
const enTransaccion=async fn=>{
  const c=await owner.connect();
  try {await c.query('BEGIN');return await fn(c);} finally {await c.query('ROLLBACK');c.release();}
};
// La semilla no trae órdenes captura-v1 entregadas: cada prueba da compromiso de trabajo (work_admin) a un trabajo con una UP
// entregada antes de hoy (hora del laboratorio) y lo retira al terminar. Su alta ya es una marca que se comprueba.
async function conTrabajoEntregado(fn){
  const t=(await owner.query(`SELECT pu.work_id,pu.order_id,min(pu.delivered_at)::text AS d FROM production_units pu
    WHERE pu.laboratory_id=$1 AND pu.delivered_at IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM work_admin wa WHERE (wa.laboratory_id,wa.work_id)=(pu.laboratory_id,pu.work_id))
    GROUP BY pu.work_id,pu.order_id
    HAVING min(pu.delivered_at)<(transaction_timestamp() AT TIME ZONE $2)::date::timestamp AT TIME ZONE $2 ORDER BY 1 LIMIT 1`,
    [lab,config.laboratoryTimezone])).rows[0];
  assert.ok(t,'la semilla tiene un trabajo con una UP entregada antes de hoy');
  const c=await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO work_admin(laboratory_id,work_id,order_id,committed_due_date)
      VALUES($1,$2,$3,($4::timestamptz AT TIME ZONE $5)::date)`,[lab,t.work_id,t.order_id,t.d,config.laboratoryTimezone]);
    const [d,...resto]=await desde(c);
    assert.equal(resto.length,0);assert.ok(new Date(d)<=new Date(t.d),`alta: ${d} ≤ ${t.d}`);
    await c.query('COMMIT');
  } finally {c.release();}
  try {return await fn(t);}
  finally {await owner.query('DELETE FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[lab,t.work_id]);}
}

test('el compromiso del trabajo y el esquema de la orden marcan el Historial solo cuando cambia lo que se lee',async()=>conTrabajoEntregado(async t=>{
  // Fecha prometida del trabajo: desde su primera entrega, nunca después del inicio de la transacción.
  await enTransaccion(async c=>{
    await c.query('UPDATE work_admin SET committed_due_date=committed_due_date+1,revision=revision+1 WHERE laboratory_id=$1 AND work_id=$2',[lab,t.work_id]);
    const [d,...resto]=await desde(c);
    assert.equal(resto.length,0);
    assert.ok(new Date(d)<=new Date(t.d),`${d} ≤ ${t.d}`);
  });
  // Sin cambio de fecha, trabajo ni laboratorio: ninguna marca.
  await enTransaccion(async c=>{
    await c.query('UPDATE work_admin SET revision=revision+1 WHERE laboratory_id=$1 AND work_id=$2',[lab,t.work_id]);
    assert.deepEqual(await desde(c),[]);
  });
  // El esquema de captura elige qué compromiso cuenta. La guarda de la orden (035/107) lo hace inmutable, pero la marca no
  // depende de ella (se puede deshabilitar): sin la guarda, cambiarlo marca desde la primera entrega de la orden y tocarlo
  // sin cambiarlo no marca.
  await enTransaccion(async c=>{
    await c.query('ALTER TABLE public.orders DISABLE TRIGGER guard_order_revision');
    await c.query('UPDATE orders SET capture_schema=capture_schema WHERE laboratory_id=$1 AND id=$2',[lab,t.order_id]);
    assert.deepEqual(await desde(c),[]);
    await c.query("UPDATE orders SET capture_schema=CASE WHEN capture_schema IS NULL THEN 'captura-v1' END WHERE laboratory_id=$1 AND id=$2",[lab,t.order_id]);
    const [d]=await desde(c);
    assert.ok(new Date(d)<=new Date(t.d),`${d} ≤ ${t.d}`);
  });
}));

test('corregir la fecha prometida de un trabajo entregado antes de hoy relee los días cerrados',async()=>conTrabajoEntregado(async t=>{
  const leer=async()=>{
    const c=await owner.connect();
    try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');return await leerHistorial(c,config,{query:{dias:30}},null);}
    finally {await c.query('ROLLBACK');c.release();}
  };
  await leer();
  const e0=estadisticasHistorialPorDias();
  await owner.query('UPDATE work_admin SET committed_due_date=committed_due_date-3,revision=revision+1 WHERE laboratory_id=$1 AND work_id=$2',[lab,t.work_id]);
  // ERP_HISTORIAL_VERIFICAR compara esta lectura con la de una pieza.
  await leer();
  const e1=estadisticasHistorialPorDias();
  assert.equal(e1.motivos.marca_pasada,(e0.motivos.marca_pasada??0)+1,JSON.stringify(e1));
}));

test('la huella de Historial cubre los disparadores de work_admin y orders',async()=>{
  const c=await owner.connect();
  const valida=async()=>(await c.query('SELECT public.history_change_valid() AS v')).rows[0].v;
  try {
    assert.equal(await valida(),true);
    for(const ddl of ['ALTER TABLE public.work_admin DISABLE TRIGGER history_record_change',
      'DROP TRIGGER history_record_truncate ON public.orders']){
      await c.query('BEGIN');
      try {await c.query(ddl);assert.equal(await valida(),false,ddl);}
      finally {await c.query('ROLLBACK');}
    }
    assert.equal(await valida(),true);
  } finally {c.release();}
});
