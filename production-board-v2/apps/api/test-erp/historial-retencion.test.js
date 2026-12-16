// 269 · Retención de las marcas de Historial (history_change_purge; David 2026-12-12). Borra solo las marcas que ya no le
// sirven a nadie (de otra instancia del servidor o de transacciones anteriores al xmin de la instantánea), deja la marca de
// la tanda (-infinity) para que ninguna base de días ni entrada de caché se reutilice con marcas borradas, y la guarda de
// solo altas sigue cerrando todo lo demás. Con ERP_HISTORIAL_VERIFICAR cada lectura se compara con la de una pieza.
import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {config} from './helpers.js';
import {owner as ownerBase} from './helpers.js';
import {leerHistorial} from '../src/modulos/produccion.js';
import {estadisticasHistorialPorDias} from '../src/dominio/historial-por-dias.js';
import {dbConLaboratorio,poolRuntime} from '../src/conexiones.js';
import {ownerDb} from '../src/config.js';
import {iniciarRetencionHistorial} from '../src/retencion-historial.js';

const owner=new pg.Pool(dbConLaboratorio(ownerDb(config),config.labId));
const runtime=poolRuntime(config);
const lab=config.labId;
before(()=>{process.env.ERP_HISTORIAL_VERIFICAR='1';});
after(async()=>{delete process.env.ERP_HISTORIAL_VERIFICAR;await owner.end();await runtime.end();await ownerBase.end();});

// Una instancia anterior del servidor (lo que deja cada reinicio) y una marca normal de esta instancia ya terminada.
const VIEJA="'2000-01-01 00:00:00+00'::timestamptz";
const sembrarViejas=async n=>{
  await owner.query(`INSERT INTO history_changes(laboratory_id,instance_started,transaction_id)
    SELECT $1,${VIEJA},g::text::xid8 FROM generate_series(1,$2) g ON CONFLICT DO NOTHING`,[lab,n]);
  await owner.query(`INSERT INTO history_change_days(laboratory_id,instance_started,transaction_id,since)
    SELECT $1,${VIEJA},g::text::xid8,'-infinity' FROM generate_series(1,$2) g ON CONFLICT DO NOTHING`,[lab,n]);
};
const contar=async()=>(await owner.query(`SELECT
  (SELECT count(*)::int FROM history_changes WHERE laboratory_id=$1 AND instance_started=${VIEJA}) AS viejas,
  (SELECT count(*)::int FROM history_change_days WHERE laboratory_id=$1 AND instance_started=${VIEJA}) AS viejas_dias,
  (SELECT count(*)::int FROM history_changes WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()) AS actuales`,[lab])).rows[0];
const purgar=async(minimo,lote)=>(await runtime.query('SELECT public.history_change_purge($1,$2) AS n',[minimo,lote])).rows[0].n;
const leer=async()=>{
  const c=await owner.connect();
  try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');return await leerHistorial(c,config,{query:{dias:30}},null);}
  finally {await c.query('ROLLBACK');c.release();}
};

test('la guarda sigue cerrando: sin la retención no se borra, ni se trunca, ni el runtime borra',async()=>{
  await sembrarViejas(3);
  for (const tabla of ['history_changes','history_change_days']) {
    await assert.rejects(owner.query(`DELETE FROM ${tabla} WHERE laboratory_id=$1 AND instance_started=${VIEJA}`,[lab]),/solo admiten altas/);
    await assert.rejects(owner.query(`UPDATE ${tabla} SET transaction_id=transaction_id WHERE laboratory_id=$1 AND instance_started=${VIEJA}`,[lab]),/solo admiten altas/);
    await assert.rejects(owner.query(`TRUNCATE ${tabla}`),/solo admiten altas/);
    await assert.rejects(runtime.query(`DELETE FROM ${tabla} WHERE laboratory_id=$1`,[lab]),{code:'42501'});
  }
  // Anotar a mano la transacción en curso no abre la guarda a otra transacción ni a otro valor.
  const c=await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('innovatech.history_purge','1',true)");
    await assert.rejects(c.query(`DELETE FROM history_changes WHERE laboratory_id=$1 AND instance_started=${VIEJA}`,[lab]),/solo admiten altas/);
  } finally {await c.query('ROLLBACK');c.release();}
  // Parámetros fuera de rango y sin laboratorio de sesión: rechazo.
  await assert.rejects(purgar(0,10),/inválidos/);
  await assert.rejects(purgar(10,0),/inválidos/);
  await assert.rejects(purgar(10,100001),/inválidos/);
  const sinLab=new pg.Pool(ownerDb(config));
  try {await assert.rejects(sinLab.query('SELECT public.history_change_purge(1,10)'),/sin laboratorio/);} finally {await sinLab.end();}
});

test('con menos marcas que el mínimo no borra nada ni marca',async()=>{
  await sembrarViejas(3);
  const antes=await contar();
  assert.equal(await purgar(1_000_000,1000),0);
  assert.deepEqual(await contar(),antes);
});

test('borra por tandas lo que sobra, deja la marca de la tanda y el Historial se relee completo una vez',async()=>{
  await sembrarViejas(250);
  await leer();
  const ultimaAntes=(await owner.query(`SELECT max(transaction_id)::text AS t FROM history_changes WHERE laboratory_id=$1
    AND instance_started=pg_postmaster_start_time()`,[lab])).rows[0].t;
  // Tanda de 100: borra 100 de cada tabla; las marcas terminadas de esta instancia también sobran.
  assert.equal(await purgar(1,100),200);
  const tanda=(await owner.query(`SELECT h.transaction_id::text AS t,d.since::text AS since FROM history_changes h
    JOIN history_change_days d USING(laboratory_id,instance_started,transaction_id)
    WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time() ORDER BY h.transaction_id DESC LIMIT 1`,[lab])).rows[0];
  // La marca de la tanda es la última de la instancia (la clave de la caché de Historial cambia) y vale para todo el pasado.
  assert.ok(ultimaAntes===null||BigInt(tanda.t)>BigInt(ultimaAntes),`${tanda.t} > ${ultimaAntes}`);
  assert.equal(tanda.since,'-infinity');
  const e0=estadisticasHistorialPorDias();
  await leer();
  const e1=estadisticasHistorialPorDias();
  assert.equal(e1.motivos.marca_pasada,(e0.motivos.marca_pasada??0)+1,JSON.stringify(e1));
  // Repetir hasta que no quede nada que sobre (salvo la marca de la última tanda, que es de esta instancia).
  while (await purgar(1,100) >= 100);
  const fin=await contar();
  assert.equal(fin.viejas,0);assert.equal(fin.viejas_dias,0);
  // El certificado de Historial sigue válido: la retención no cambia la estructura.
  assert.equal((await owner.query('SELECT public.history_change_valid() AS v')).rows[0].v,true);
  // Tras la última tanda, una lectura vuelve a leer los días completos y la siguiente ya no (sale de la caché de Historial o
  // reutiliza los días cerrados).
  await leer();
  const e2=estadisticasHistorialPorDias();
  await leer();
  const e3=estadisticasHistorialPorDias();
  assert.equal(e3.completas,e2.completas,JSON.stringify({e2,e3}));
});

test('una lectura abierta durante la retención sigue coherente y la siguiente no reutiliza nada con marcas borradas',async()=>{
  await sembrarViejas(5);
  const estacion=(await owner.query('SELECT id,label FROM stations WHERE laboratory_id=$1 ORDER BY code LIMIT 1',[lab])).rows[0];
  const a=await owner.connect();
  try {
    await a.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const antes=await leerHistorial(a,config,{query:{dias:30}},null);
    // Otra transacción cambia una estación (marca de todo el pasado) y confirma; la retención la borra mientras A sigue
    // abierta (A no tiene xid: no retiene el horizonte).
    await owner.query("UPDATE stations SET label=label||' · ret',revision=revision+1 WHERE laboratory_id=$1 AND id=$2",[lab,estacion.id]);
    assert.ok((await purgar(1,100000))>0);
    const marca=(await owner.query(`SELECT count(*)::int AS n FROM history_changes WHERE laboratory_id=$1
      AND instance_started=pg_postmaster_start_time() AND transaction_id<pg_snapshot_xmin(pg_current_snapshot())`,[lab])).rows[0].n;
    assert.ok(marca<=1,`solo queda la marca de la tanda (${marca})`);
    // A sigue viendo su instantánea (la verificación la compara con la lectura de una pieza en la misma transacción).
    assert.deepEqual(await leerHistorial(a,config,{query:{dias:30}},null),antes);
  } finally {await a.query('ROLLBACK');a.release();}
  try {
    // Una lectura nueva no reutiliza la base ni la caché de A: lee completo y coincide con la lectura de una pieza.
    const e0=estadisticasHistorialPorDias();
    await leer();
    const e1=estadisticasHistorialPorDias();
    assert.equal(e1.completas,e0.completas+1,JSON.stringify({e0,e1}));
  } finally {
    await owner.query('UPDATE stations SET label=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[lab,estacion.id,estacion.label]);
  }
});

test('el temporizador de la API corre la retención con su bloqueo y se detiene',async()=>{
  await sembrarViejas(30);
  const eventos=[];
  const r=iniciarRetencionHistorial(runtime,{primeraMs:60_000,cadaMs:60_000,minimo:10,lote:1000,registrar:e=>eventos.push(e)});
  try {
    const n=await r.pasada();
    assert.ok(n>=60,`borró ${n}`);
    assert.equal((await contar()).viejas,0);
    // Otra instancia con el bloqueo tomado: la pasada no hace nada.
    const c=await owner.connect();
    try {
      await c.query("SELECT pg_advisory_lock(hashtext('historial.retencion'))");
      await sembrarViejas(30);
      assert.equal(await r.pasada(),null);
    } finally {await c.query("SELECT pg_advisory_unlock(hashtext('historial.retencion'))");c.release();}
    assert.ok((await r.pasada())>=60);
  } finally {await r.stop();}
});
