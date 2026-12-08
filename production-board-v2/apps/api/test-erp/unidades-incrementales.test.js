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
    // La UP sale de la ventana (entregada hace 31 días) y luego se borra: las dos marcas se aplican.
    await owner.query(`UPDATE production_units SET status='entregada',delivered_at=now()-interval '31 days' WHERE laboratory_id=$1 AND id=$2`,[lab,unidad]).catch(()=>null);
    const fuera=await leer(cfg);
    const estado=(await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unidad])).rows[0].status;
    assert.equal(fuera.some(r=>r.unit_id===unidad),estado!=='entregada');
    await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unidad]);
    const e3=estadisticasUnidadesIncrementales();
    const borrada=await leer(cfg);
    assert.ok(!borrada.some(r=>r.unit_id===unidad));assert.equal(delta(e3,estadisticasUnidadesIncrementales()).incrementales,1);
  }finally{await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unidad]);await app.close();}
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
  assert.deepEqual(delta(e1,estadisticasUnidadesIncrementales()).motivos,{aislamiento:1});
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
