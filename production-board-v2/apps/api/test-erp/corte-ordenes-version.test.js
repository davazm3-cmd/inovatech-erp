import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {reintentosTransitorios} from '../src/commands.js';
import {olvidarVersionesLectura,envejecerVersionLectura} from '../src/dominio/version-lectura.js';

// P7 opción A, sprint 4b: el corte de Órdenes referencia una versión de lectura compartida (migración 103) en vez de
// copiar sus bloques por actor; el contrato público de páginas no cambia.
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
async function actores(n){
  const rol=randomUUID(),s=[];
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)',[config.labId,rol,`Corte órdenes ${rol.slice(0,8)} · SINTÉTICO`]);
  for(const p of ['ordenes.leer','ordenes.economia'])
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)",[randomUUID(),config.labId,rol,p]);
  for(let i=0;i<n;i++){const id=randomUUID();
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,id,`Corte órdenes ${i+1} · SINTÉTICO`]);
    await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)',[config.labId,id,rol]);
    s.push(await sesion(id));}
  return s;
}
async function todas(http,s,id,limit=17){
  const items=[];let cursor=null;
  do{const p=ok(await http.get(s,`/api/v1/tablero/ordenes?consulta_id=${id}&limit=${limit}${cursor?'&cursor='+cursor:''}`));items.push(...p.items);cursor=p.next_cursor;}while(cursor);
  return items;
}
// Versiones viejas sin corte vigente, como las que deja la suite tras más de seis minutos (así falló en el CI del
// 2026-11-23: los cortes simultáneos chocaban al borrarlas dentro de su transacción). La limpieza corre tras el COMMIT.
async function versionesViejas(n){
  const ids=[];
  for(let k=0;k<n;k++){const id=randomUUID();ids.push(id);
    await owner.query(`INSERT INTO read_versions(laboratory_id,id,resource,created_at,items_total) VALUES($1,$2,'ordenes',now()-interval '10 minutes',0)`,[config.labId,id]);}
  return ids;
}
async function quedan(ids){
  const sql='SELECT count(*)::int AS n FROM read_versions WHERE laboratory_id=$1 AND id=ANY($2::uuid[])';
  for(let t=0;t<50;t++){const n=(await owner.query(sql,[config.labId,ids])).rows[0].n;if(n===0)return 0;await new Promise(r=>setTimeout(r,100));}
  return (await owner.query(sql,[config.labId,ids])).rows[0].n;
}
const reintentos=()=>['40001','23505','40P01'].map(k=>reintentosTransitorios.get(k)??0);

test('10 cortes simultáneos de Órdenes, con versiones viejas por limpiar: una versión, ningún bloque por actor, páginas iguales, sin reintentos y la limpieza ocurre',async()=>{
  const app=await nuevaApp(),http=cliente(app);
  try{
    const sesiones=await actores(10),viejas=await versionesViejas(5),antes=reintentos();
    const cortes=await Promise.all(sesiones.map(s=>http.post(s,'/api/v1/tablero/ordenes/consultas',{})));
    for(const r of cortes)ok(r,201);
    const ids=cortes.map(r=>r.body.consulta_id);
    const v=(await owner.query('SELECT DISTINCT version_id FROM read_queries WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,ids])).rows;
    assert.equal(v.length,1,'todos referencian la misma versión');
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM read_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,v[0].version_id])).rows[0].n,1);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM read_query_items WHERE laboratory_id=$1 AND query_id=ANY($2::uuid[])',[config.labId,ids])).rows[0].n,0);
    assert.deepEqual(reintentos(),antes,'sin reintentos 40001, 23505 ni 40P01');
    const a=await todas(http,sesiones[0],ids[0]),b=await todas(http,sesiones[9],ids[9],50);
    assert.deepEqual(a,b);assert.ok(a.length>0);
    assert.equal(await quedan(viejas),0,'la limpieza tras el COMMIT borra las versiones viejas sin corte vigente');
  }finally{await app.close();}
});

test('expulsada la versión de memoria las páginas salen de la tabla, iguales; sin versión, CONSULTA_VENCIDA',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin');
  try{
    const id=ok(await http.post(admin,'/api/v1/tablero/ordenes/consultas',{}),201).consulta_id;
    const antes=await todas(http,admin,id);
    olvidarVersionesLectura();
    assert.deepEqual(await todas(http,admin,id,50),antes);
    const {version_id}=(await owner.query('SELECT version_id FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0];
    await owner.query('DELETE FROM read_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,version_id]);
    olvidarVersionesLectura();
    const r=await http.get(admin,`/api/v1/tablero/ordenes?consulta_id=${id}&limit=5`);
    assert.equal(r.status,409);assert.equal(r.body.code,'CONSULTA_VENCIDA');
  }finally{await app.close();}
});

// La limpieza borraba la versión de un corte que seguía en la caché (nadie la referenciaba ya) y todo corte posterior con esos
// filtros apuntaba a una versión inexistente: CONSULTA_VENCIDA en cada intento hasta la siguiente escritura.
test('un corte en caché que se reutiliza tras la limpieza conserva una versión guardada: con uso reciente no se borra y sin él estrena otra',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin');
  const cortar=async filtros=>{const id=ok(await http.post(admin,'/api/v1/tablero/ordenes/consultas',filtros),201).consulta_id;
    return {id,version:(await owner.query('SELECT version_id FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0].version_id};};
  const soltar=async version=>{
    await owner.query("DELETE FROM read_queries WHERE laboratory_id=$1 AND version_id=$2",[config.labId,version]);
    await owner.query("UPDATE read_versions SET created_at=clock_timestamp()-interval '10 minutes' WHERE laboratory_id=$1 AND id=$2",[config.labId,version]);};
  const existe=async version=>(await owner.query('SELECT 1 FROM read_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,version])).rowCount;
  try{
    const a=await cortar({}),filas=await todas(http,admin,a.id);
    await soltar(a.version);
    const viejas=await versionesViejas(1);await cortar({estado:'entregada'});assert.equal(await quedan(viejas),0,'la limpieza corrió');
    const b=await cortar({});assert.equal(b.version,a.version,'el corte sigue en la caché');
    olvidarVersionesLectura();assert.deepEqual(await todas(http,admin,b.id),filas,'con uso reciente su versión no se borró');
    await soltar(a.version);envejecerVersionLectura(a.version,7*60_000);
    await cortar({estado:'entregada'});assert.equal(await quedan([a.version]),0,'sin uso reciente sí se borra');
    const c=await cortar({});assert.notEqual(c.version,a.version);assert.equal(await existe(c.version),1);
    olvidarVersionesLectura();assert.deepEqual(await todas(http,admin,c.id),filas);
  }finally{await app.close();}
});
