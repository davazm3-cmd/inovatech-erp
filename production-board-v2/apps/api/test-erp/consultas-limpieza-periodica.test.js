// Hoja de ruta, fila 26: el proceso servidor borra por tandas los cortes de lectura vencidos aunque nadie abra listados,
// y sus filas (read_query_items) caen en cascada. Un corte vigente no se toca. Con varias instancias, solo limpia la que
// toma el bloqueo consultivo de la pasada (Tanda 1, David, 2026-11-19). Datos SINTÉTICOS.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp} from './helpers.js';
let app;
before(async()=>{app=await nuevaApp({dispatcher:false,limpiezaConsultas:{cadaMs:3_600_000,tanda:2}});});
after(async()=>{if(app)await app.close();await owner.end();});
const corte=async(vencidoHaceMin)=>{
  const id=randomUUID();
  await owner.query(`INSERT INTO read_queries(laboratory_id,id,actor_id,resource,authorization_hash,filters,created_at,expires_at,summary)
    VALUES($1,$2,$3,'prueba-limpieza','x','{}',clock_timestamp()-make_interval(mins=>$4+5),clock_timestamp()-make_interval(mins=>$4),'{}')`,
  [config.labId,id,USERS.admin,vencidoHaceMin]);
  await owner.query(`INSERT INTO read_query_items(laboratory_id,query_id,position,payload) VALUES($1,$2,1,'{}'),($1,$2,2,'{}')`,[config.labId,id]);
  return id;
};
const existe=async id=>(await owner.query('SELECT 1 FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rowCount>0;
test('una pasada borra todos los cortes vencidos por tandas, con sus filas, y deja los vigentes',async()=>{
  const vencidos=[await corte(10),await corte(20),await corte(30),await corte(40),await corte(50)];
  const vigente=await corte(-5);
  const borradas=await app.limpiezaConsultas.pasada();
  assert.ok(borradas>=5,`borró ${borradas}`);
  for(const id of vencidos)assert.equal(await existe(id),false);
  assert.equal(await existe(vigente),true);
  assert.equal((await owner.query('SELECT count(*)::int n FROM read_query_items WHERE laboratory_id=$1 AND query_id=ANY($2::uuid[])',[config.labId,vencidos])).rows[0].n,0);
  await owner.query('DELETE FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,vigente]);
});
test('si otra instancia tiene el bloqueo de la limpieza, la pasada no borra nada; al soltarlo, la siguiente sí',async()=>{
  const vencido=await corte(15);
  const otra=await owner.connect();
  try{
    assert.equal((await otra.query("SELECT pg_try_advisory_lock(hashtext('consultas.limpieza')) AS ok")).rows[0].ok,true);
    assert.equal(await app.limpiezaConsultas.pasada(),null,'con el bloqueo tomado por otra instancia la pasada no corre');
    assert.equal(await existe(vencido),true);
    await otra.query("SELECT pg_advisory_unlock(hashtext('consultas.limpieza'))");
  }finally{otra.release();}
  assert.ok(await app.limpiezaConsultas.pasada()>=1);
  assert.equal(await existe(vencido),false);
});
test('dos pasadas a la vez: entre ambas borran todo, a lo sumo una queda fuera (null) y el bloqueo queda libre',async()=>{
  for(let i=0;i<6;i++)await corte(60+i);
  const r=await Promise.all([app.limpiezaConsultas.pasada(),app.limpiezaConsultas.pasada()]);
  assert.equal(r.filter(n=>n===null).length<=1,true,JSON.stringify(r));
  assert.equal(r.reduce((a,n)=>a+(n??0),0)>=6,true,JSON.stringify(r));
  const libre=await owner.connect();
  try{
    assert.equal((await libre.query("SELECT pg_try_advisory_lock(hashtext('consultas.limpieza')) AS ok")).rows[0].ok,true);
    await libre.query("SELECT pg_advisory_unlock(hashtext('consultas.limpieza'))");
  }finally{libre.release();}
});
