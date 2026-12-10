// LIS-30 sprint 4 (264): cada marca de Historial anota desde qué instante pudo cambiar el resultado, y el lector reutiliza
// los días cerrados si todas las marcas nuevas son de hoy en adelante. Con ERP_HISTORIAL_VERIFICAR cada lectura se compara
// con la de una pieza. Datos de la semilla; toda escritura se deshace o es inocua.
import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {config} from './helpers.js';
import {owner as ownerBase} from './helpers.js';
import {leerHistorial} from '../src/modulos/produccion.js';
import {estadisticasHistorialPorDias} from '../src/dominio/historial-por-dias.js';
import {dbConLaboratorio,poolRuntime} from '../src/conexiones.js';
import {ownerDb} from '../src/config.js';

const owner=new pg.Pool(dbConLaboratorio(ownerDb(config),config.labId));
const lab=config.labId;
before(()=>{process.env.ERP_HISTORIAL_VERIFICAR='1';});
after(async()=>{delete process.env.ERP_HISTORIAL_VERIFICAR;await owner.end();await ownerBase.end();});

// Instantes que anotó la transacción en curso.
const desde=async c=>(await c.query(`SELECT since::text FROM history_change_days WHERE laboratory_id=$1
  AND transaction_id=pg_current_xact_id() ORDER BY since`,[lab])).rows.map(r=>r.since);
const enTransaccion=async fn=>{
  const c=await owner.connect();
  try {await c.query('BEGIN');return await fn(c);} finally {await c.query('ROLLBACK');c.release();}
};

test('cada fuente anota desde qué instante cambia el historial',async()=>{
  const pu=(await owner.query(`SELECT id,order_id,created_at::text FROM production_units WHERE laboratory_id=$1 AND status='en_flujo'
    ORDER BY id LIMIT 1`,[lab])).rows[0];
  assert.ok(pu,'la semilla tiene una UP en flujo');
  // Un cambio sin fechas, orden, trabajo ni laboratorio no cambia el historial.
  await enTransaccion(async c=>{
    await c.query('UPDATE production_units SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[lab,pu.id]);
    assert.deepEqual(await desde(c),['infinity']);
  });
  // Estaciones: todo el historial.
  await enTransaccion(async c=>{
    await c.query("UPDATE stations SET label=label||' · día',revision=revision+1 WHERE laboratory_id=$1 AND id=(SELECT id FROM stations WHERE laboratory_id=$1 ORDER BY code LIMIT 1)",[lab]);
    assert.deepEqual(await desde(c),['-infinity']);
  });
  // Fecha compromiso: desde la primera entrega de la orden, nunca después del inicio de la transacción.
  const entregada=(await owner.query(`SELECT pu.order_id,min(pu.delivered_at)::text AS d FROM production_units pu
    WHERE pu.laboratory_id=$1 AND pu.delivered_at IS NOT NULL GROUP BY pu.order_id ORDER BY 1 LIMIT 1`,[lab])).rows[0];
  if(entregada)await enTransaccion(async c=>{
    await c.query(`UPDATE order_admin SET committed_due_date=committed_due_date+1,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2`,[lab,entregada.order_id]);
    const [d]=await desde(c);
    assert.ok(new Date(d)<=new Date(entregada.d),`${d} ≤ ${entregada.d}`);
  });
});

test('los días cerrados se reutilizan con escrituras de hoy y se releen con una del pasado',async()=>{
  const leer=async()=>{
    const c=await owner.connect();
    try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');return await leerHistorial(c,config,{query:{dias:30}},null);}
    finally {await c.query('ROLLBACK');c.release();}
  };
  const pu=(await owner.query(`SELECT id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' ORDER BY id LIMIT 1`,[lab])).rows[0];
  await leer();
  // Una marca de hoy en adelante (sin cambio real): incremental.
  const e0=estadisticasHistorialPorDias();
  await owner.query('UPDATE production_units SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[lab,pu.id]);
  const a=await leer();
  const e1=estadisticasHistorialPorDias();
  assert.equal(e1.incrementales,e0.incrementales+1,JSON.stringify(e1));
  // Una marca de antes de hoy: cambiar la fecha compromiso de una orden entregada antes de hoy relee los 30 días (y la
  // verificación compara el resultado con la lectura de una pieza).
  const orden=(await owner.query(`SELECT pu.order_id FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.delivered_at IS NOT NULL
    GROUP BY pu.order_id HAVING min(pu.delivered_at)<(transaction_timestamp() AT TIME ZONE $2)::date::timestamp AT TIME ZONE $2
    ORDER BY 1 LIMIT 1`,[lab,config.laboratoryTimezone])).rows[0];
  assert.ok(orden,'la semilla tiene una orden entregada antes de hoy');
  try {
    await owner.query('UPDATE order_admin SET committed_due_date=committed_due_date-3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,orden.order_id]);
    const b=await leer();
    const e2=estadisticasHistorialPorDias();
    assert.equal(e2.motivos.marca_pasada,(e1.motivos.marca_pasada??0)+1,JSON.stringify(e2));
    assert.ok(a.days.length===30&&b.days.length===30);
  } finally {
    await owner.query('UPDATE order_admin SET committed_due_date=committed_due_date+3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,orden.order_id]);
  }
  // Tras volver a leer los 30 días, la siguiente escritura de hoy vuelve a ser incremental.
  await leer();
  const e3=estadisticasHistorialPorDias();
  await owner.query('UPDATE production_units SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[lab,pu.id]);
  await leer();
  assert.equal(estadisticasHistorialPorDias().incrementales,e3.incrementales+1);
});

test('la bitácora de días solo se lee, por laboratorio, y la huella de Historial falla cerrado sin su guarda o su RLS',async()=>{
  // Rol runtime: sin variable de sesión o con otro laboratorio no ve filas; con el suyo las ve; nunca escribe.
  const sin=new pg.Pool({...config.db,max:1}),otro=new pg.Pool({...dbConLaboratorio(config.db,randomUUID()),max:1}),runtime=poolRuntime(config);
  try {
    assert.equal((await sin.query('SELECT count(*)::int AS n FROM history_change_days')).rows[0].n,0);
    assert.equal((await otro.query('SELECT count(*)::int AS n FROM history_change_days')).rows[0].n,0);
    assert.ok((await runtime.query('SELECT count(*)::int AS n FROM history_change_days')).rows[0].n>0);
    await assert.rejects(runtime.query("INSERT INTO history_change_days VALUES($1,now(),pg_current_xact_id(),now())",[lab]),/permission denied|permiso/i);
  } finally {await sin.end();await otro.end();await runtime.end();}
  const huella=async c=>(await c.query('SELECT public.history_change_fingerprint() AS h')).rows[0].h;
  const valida=async c=>(await c.query('SELECT public.history_change_valid() AS v')).rows[0].v;
  const c=await owner.connect();
  try {
    const antes=await huella(c);
    assert.equal(await valida(c),true);
    for(const ddl of ['ALTER TABLE public.history_change_days DISABLE ROW LEVEL SECURITY',
      'DROP POLICY rls_laboratorio ON public.history_change_days',
      'ALTER TABLE public.history_change_days DISABLE TRIGGER history_change_days_immutable']){
      await c.query('BEGIN');
      try {
        await c.query(ddl);
        assert.notEqual(await huella(c),antes,ddl);
        assert.equal(await valida(c),false,ddl);
      } finally {await c.query('ROLLBACK');}
    }
    assert.equal(await valida(c),true);
  } finally {c.release();}
});
