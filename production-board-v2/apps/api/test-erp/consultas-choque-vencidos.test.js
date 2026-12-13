// LIS-30 sprint 6: el tope de tres cortes por actor y la limpieza de cortes vencidos nunca borran la misma fila, así que
// ninguno espera al otro. Antes, el tope por actor borraba también su corte vencido; si una limpieza de vencidos lo tenía
// tomado, el corte del actor esperaba hasta que la otra transacción terminara (y en REPEATABLE READ fallaba luego con
// 40001); al revés igual. En Railway (2026-12-10) un corte de Consumo esperó 10,9 s hasta el statement_timeout, con este
// choque como causa probable. lock_timeout convierte cualquier espera en un error inmediato. Cada corrida usa recursos
// propios, así que la prueba se puede repetir sobre la misma base. Datos SINTÉTICOS.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,sesion} from './helpers.js';
import {authFor} from '../src/security.js';
import {guardarConsulta} from '../src/consultas-lectura.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

let actor;
const corrida=randomUUID().slice(0,8),recurso=nombre=>`prueba-choque-${nombre}-${corrida}`;
before(async()=>{await exigirBaseDePrueba(owner,config.db.database);actor=await sesion('coordinador');});
after(async()=>{await owner.end();});

async function enComando(f){
  const c=await owner.connect();
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    c.auth=await authFor(c,config,actor.token);
    const r=await f(c);await c.query('COMMIT');return r;
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const guardar=(c,resource)=>guardarConsulta(c,config,c.auth,resource,{},{items:[],summary:{total:0}});
// Corte del actor creado hace `creadoHaceMin` minutos que vence en `venceEnMin` (negativo: ya vencido).
async function corte(resource,creadoHaceMin,venceEnMin){
  const id=randomUUID();
  await owner.query(`INSERT INTO read_queries(laboratory_id,id,actor_id,resource,authorization_hash,filters,created_at,expires_at,summary)
    VALUES($1,$2,$3,$4,'x','{}',clock_timestamp()-make_interval(secs=>$5::float8*60),clock_timestamp()+make_interval(secs=>$6::float8*60),'{}')`,
  [config.labId,id,actor.user,resource,creadoHaceMin,venceEnMin]);
  return id;
}
// Dos cortes vigentes y uno vencido hace diez minutos: el vencido es el tercero más reciente, el que el tope por actor
// borraría si no distinguiera vigentes de vencidos.
const preparar=async resource=>({vencido:await corte(resource,15,-10),vigentes:[await corte(resource,2,3),await corte(resource,1,4)]});
// La misma sentencia que la limpieza periódica (iniciarLimpiezaConsultas), en otra transacción.
const LIMPIEZA=`DELETE FROM read_queries WHERE laboratory_id=$1 AND id IN (
  SELECT id FROM read_queries WHERE laboratory_id=$1 AND expires_at<=clock_timestamp()-interval '1 minute' ORDER BY expires_at LIMIT 1000)`;
const existe=async id=>(await owner.query('SELECT 1 FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rowCount>0;

// Va primero: la limpieza de vencidos dentro del comando corre a lo sumo cada 30 s por proceso, y este es el primer
// guardado del proceso. Las dos pruebas siguientes ya no la ejecutan y miden solo el tope por actor frente a otra limpieza.
test('la limpieza de vencidos del comando borra los vencidos hace más de un minuto y deja los recién vencidos',async()=>{
  const r=recurso('margen');
  const viejo=await corte(r,10*365*24*60+5,-10*365*24*60),reciente=await corte(r,5.5,-0.5);
  await enComando(c=>guardar(c,recurso('margen-otro')));
  assert.equal(await existe(viejo),false,'el vencido hace años se borra');
  assert.equal(await existe(reciente),true,'el vencido hace medio minuto espera al margen');
});

test('con la limpieza de vencidos a medio confirmar, el corte nuevo del actor no la espera',async()=>{
  const r=recurso('a'),{vencido,vigentes}=await preparar(r);
  const limpieza=await owner.connect();
  try{
    await limpieza.query('BEGIN');
    assert.ok((await limpieza.query(LIMPIEZA,[config.labId])).rowCount>=1);
    const nuevo=await enComando(async c=>{await c.query("SET LOCAL lock_timeout='1s'");return guardar(c,r);});
    assert.ok(nuevo.consulta_id);
    await limpieza.query('COMMIT');
  }catch(e){await limpieza.query('ROLLBACK').catch(()=>{});throw e;}finally{limpieza.release();}
  assert.equal(await existe(vencido),false,'la limpieza borró el vencido');
  // El tope por actor dejó sus tres cortes vigentes más recientes: los dos previos y el nuevo.
  for(const id of vigentes)assert.equal(await existe(id),true);
});

test('con el corte del actor a medio confirmar, la limpieza de vencidos no lo espera',async()=>{
  const r=recurso('b'),{vencido,vigentes}=await preparar(r);
  const comando=await owner.connect();
  try{
    await comando.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    comando.auth=await authFor(comando,config,actor.token);
    await guardar(comando,r);
    const limpieza=await owner.connect();
    try{
      await limpieza.query('BEGIN');await limpieza.query("SET LOCAL lock_timeout='1s'");
      assert.ok((await limpieza.query(LIMPIEZA,[config.labId])).rowCount>=1);
      await limpieza.query('COMMIT');
    }catch(e){await limpieza.query('ROLLBACK').catch(()=>{});throw e;}finally{limpieza.release();}
    await comando.query('COMMIT');
  }catch(e){await comando.query('ROLLBACK').catch(()=>{});throw e;}finally{comando.release();}
  assert.equal(await existe(vencido),false);
  for(const id of vigentes)assert.equal(await existe(id),true);
});
