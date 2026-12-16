import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,nuevaAppListasSinAtraso,cliente,sesion,capturarOrden} from './helpers.js';
import {reintentosTransitorios} from '../src/commands.js';
import {estadisticasVersiones,olvidarVersiones,esperarPersistencias,construirVersion,persistirTrasConfirmar,versionEnMemoria,envejecerVersion,limpiarVersiones} from '../src/dominio/version-tablero.js';

// P7 opción A, sprint 2: el corte de Producción es un descriptor sobre una versión compacta persistida una vez por
// generación. Estas pruebas cubren lo que cambia de contrato interno sin cambiar el público: una sola versión con
// muchos cortes simultáneos, estabilidad del corte frente a escrituras posteriores, servicio desde la tabla tras
// expulsar la memoria (equivale a reiniciar la API) y vencimiento si la versión ya no existe.
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
async function todas(http,s,consulta,limit=50){
  const items=[];let cursor=null,primera=null;
  do{const p=ok(await http.get(s,`/api/v1/produccion/tablero?consulta_id=${consulta}&limit=${limit}${cursor?'&cursor='+cursor:''}`));
    primera??=p;items.push(...p.items);cursor=p.next_cursor;}while(cursor);
  return {items,primera};
}
// Veinte actores distintos (como el arnés de volumen): el mismo usuario en veinte sesiones serializa por su candado de
// cortes y su límite de tres cortes, que no es lo que se prueba aquí. Rol propio con solo los permisos de la ruta, para
// no aparecer en listas de otras pruebas (p. ej. gestores de cobranza).
async function actores(n){
  const rol=randomUUID(),s=[];
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)',[config.labId,rol,`Corte versión ${rol.slice(0,8)} · SINTÉTICO`]);
  for(const p of ['produccion.leer','ordenes.leer'])
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)",[randomUUID(),config.labId,rol,p]);
  for(let i=0;i<n;i++){const id=randomUUID();
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,id,`Corte versión ${i+1} · SINTÉTICO`]);
    await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)',[config.labId,id,rol]);
    s.push(await sesion(id));}
  return s;
}
// Versiones viejas sin corte vigente, como las que deja la suite tras más de seis minutos (así falló en el CI del
// 2026-11-23: los cortes simultáneos chocaban al borrarlas dentro de su transacción). La limpieza corre tras el COMMIT.
async function versionesViejas(n){
  const ids=[];
  for(let k=0;k<n;k++){const id=randomUUID();ids.push(id);
    await owner.query(`INSERT INTO production_board_versions(laboratory_id,id,generation,created_at,rows_total,bytes,payload)
      VALUES($1,$2,$3,now()-interval '10 minutes',0,1,'\\x00')`,[config.labId,id,`vieja · SINTÉTICO:${id}`]);}
  return ids;
}
async function quedan(sql,ids){
  for(let t=0;t<50;t++){const n=(await owner.query(sql,[config.labId,ids])).rows[0].n;if(n===0)return 0;await new Promise(r=>setTimeout(r,100));}
  return (await owner.query(sql,[config.labId,ids])).rows[0].n;
}
const reintentos=()=>({r40001:reintentosTransitorios.get('40001')??0,r23505:reintentosTransitorios.get('23505')??0,r40P01:reintentosTransitorios.get('40P01')??0});

test('20 cortes simultáneos de la misma generación, con versiones viejas por limpiar: una sola versión persistida, ningún reintento y la limpieza ocurre',async()=>{
  const app=await nuevaApp(),http=cliente(app);
  try{
    const sesiones=await actores(20);
    await http.get(sesiones[0],'/api/v1/produccion/resumen');
    const viejas=await versionesViejas(5);
    const antes=reintentos(),e0=estadisticasVersiones();
    const cortes=await Promise.all(sesiones.map(s=>http.post(s,'/api/v1/produccion/tablero/consultas',{})));
    for(const r of cortes)ok(r,201);
    const ids=cortes.map(r=>r.body.consulta_id);
    const filas=(await owner.query('SELECT DISTINCT version_id FROM read_queries WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,ids])).rows;
    assert.equal(filas.length,1,'todos los cortes referencian la misma versión');
    // Sprint 5: la versión se guarda después de responder; se espera a ese guardado.
    await esperarPersistencias();
    const versiones=(await owner.query('SELECT count(*)::int AS n FROM production_board_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,filas[0].version_id])).rows[0].n;
    assert.equal(versiones,1,'la versión se persistió una vez');
    const e1=estadisticasVersiones();
    assert.ok(e1.persistidas-e0.persistidas<=1,'a lo sumo una persistencia por la generación');
    assert.deepEqual(reintentos(),antes,'sin reintentos 40001, 23505 ni 40P01');
    const items=(await owner.query('SELECT count(*)::int AS n FROM read_query_items WHERE laboratory_id=$1 AND query_id=ANY($2::uuid[])',[config.labId,ids])).rows[0].n;
    assert.equal(items,0,'ningún corte de Producción guarda páginas propias');
    // Todos los actores (mismas facetas, distinto reloj de corte) ven las mismas UP en el mismo orden.
    const a=await todas(http,sesiones[0],ids[0]),b=await todas(http,sesiones[19],ids[19]);
    assert.deepEqual(a.items.map(u=>u.id),b.items.map(u=>u.id));
    assert.equal(await quedan('SELECT count(*)::int AS n FROM production_board_versions WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',viejas),0,
      'la limpieza tras el COMMIT borra las versiones viejas sin corte vigente');
  }finally{await app.close();}
});

test('el corte anterior es estable tras escrituras confirmadas y sus páginas no cambian',async()=>{
  // Lee quien no escribió y espera ver la escritura en el corte nuevo: listas sin atraso (LIS-30, ver helpers.js).
  const app=await nuevaAppListasSinAtraso(),http=cliente(app),admin=await sesion('admin'),recepcion=await sesion('recepcion');
  try{
    const cut=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201);
    const antes=await todas(http,admin,cut.consulta_id);
    for(let k=0;k<3;k++)await capturarOrden(http,recepcion,{patient:`Estabilidad corte ${k} · SINTÉTICO`});
    const despues=await todas(http,admin,cut.consulta_id);
    assert.deepEqual(despues.items,antes.items,'el corte anterior no cambia');
    assert.equal(despues.primera.total,antes.primera.total);
    // Un corte nuevo sí ve las escrituras (otra generación, otra versión).
    const nuevo=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201);
    const v=(await owner.query('SELECT id,version_id FROM read_queries WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,[cut.consulta_id,nuevo.consulta_id]])).rows;
    assert.equal(new Set(v.map(r=>r.version_id)).size,2,'el corte nuevo usa otra versión');
  }finally{await app.close();}
});

test('expulsada la versión de memoria (como tras reiniciar la API) las páginas salen de la tabla, iguales',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin');
  let antes,consulta;
  try{
    consulta=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201).consulta_id;
    antes=await todas(http,admin,consulta,17);
  }finally{await app.close();}
  olvidarVersiones();
  const app2=await nuevaApp(),http2=cliente(app2);
  try{
    const e0=estadisticasVersiones();
    const despues=await todas(http2,admin,consulta,17);
    assert.deepEqual(despues.items,antes.items);
    assert.equal(estadisticasVersiones().paginas_tabla-e0.paginas_tabla,1,'la primera página carga la versión desde la tabla; las siguientes desde memoria');
  }finally{await app2.close();}
});

test('si la versión ya no existe ni en memoria ni en la tabla, el corte responde CONSULTA_VENCIDA',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin');
  try{
    const consulta=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201).consulta_id;
    const {version_id}=(await owner.query('SELECT version_id FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,consulta])).rows[0];
    await esperarPersistencias();
    await owner.query('DELETE FROM production_board_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,version_id]);
    olvidarVersiones();
    const r=await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${consulta}&limit=5`);
    assert.equal(r.status,409);assert.equal(r.body.code??r.body.error?.code,'CONSULTA_VENCIDA');
  }finally{await app.close();}
});

test('el corte responde sin esperar a guardar su versión; sus páginas salen de memoria y la versión se guarda después',async()=>{
  // LIS-30 sprint 5: con la tabla de versiones bloqueada, el corte igual responde y sus páginas se sirven; al soltarla,
  // la versión queda guardada una vez.
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin');
  const candado=await owner.connect();
  let soltado=false;
  try{
    await esperarPersistencias();
    await candado.query('BEGIN');
    await candado.query('LOCK TABLE production_board_versions IN EXCLUSIVE MODE');
    const e0=estadisticasVersiones();
    const consulta=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201).consulta_id;
    const {version_id}=(await owner.query('SELECT version_id FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,consulta])).rows[0];
    const pagina=ok(await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${consulta}&limit=5`));
    assert.ok(pagina.items.length>0);
    assert.equal(estadisticasVersiones().persistidas,e0.persistidas,'aún no se guarda: la tabla sigue bloqueada');
    await candado.query('COMMIT');soltado=true;
    await esperarPersistencias();
    assert.equal(estadisticasVersiones().persistidas,e0.persistidas+1);
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM production_board_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,version_id])).rows[0].n,1);
  }finally{if(!soltado)await candado.query('ROLLBACK');candado.release();await app.close();}
});

test('si guardar la versión falla dos veces, se registra el fallo y la versión deja de servirse',async()=>{
  // Conexión de guardado que siempre falla (costura del módulo: el pool se pasa como argumento).
  const v=construirVersion({memo:new WeakMap(),entrada:{apiUnits:[],pending:[]},clave:'falla · SINTÉTICO',plazos:null});
  const pool={query:async()=>{throw new Error('sin conexión · SINTÉTICO');}};
  const e0=estadisticasVersiones(),errores=[],original=console.error;
  console.error=m=>errores.push(String(m));
  try{
    assert.equal(persistirTrasConfirmar({},pool,config,v),true);
    assert.equal(versionEnMemoria(v.id),v,'mientras se intenta guardar, la versión se sirve desde memoria');
    olvidarVersiones();
    assert.equal(versionEnMemoria(v.id),v,'sigue servible aunque el LRU la olvide');
    await esperarPersistencias();
  }finally{console.error=original;}
  assert.equal(estadisticasVersiones().persistencias_fallidas-e0.persistencias_fallidas,2,'un reintento');
  assert.equal(estadisticasVersiones().persistidas,e0.persistidas);
  assert.ok(errores.some(m=>m.includes('version-tablero:guardar')),'el fallo queda registrado');
  assert.equal(versionEnMemoria(v.id),null,'tras el segundo fallo la página responde CONSULTA_VENCIDA');
  assert.equal(v.persistiendo,false,'un corte nuevo de esa versión la puede volver a guardar');
});

test('con 4 guardados pendientes, la versión siguiente no se encola: se registra y un corte nuevo la puede reintentar',async()=>{
  await esperarPersistencias();
  // Conexión de guardado detenida hasta soltarla: las 4 primeras versiones quedan pendientes.
  let soltar;const detenida=new Promise(r=>{soltar=r;});
  const pool={query:async()=>{await detenida;return {rowCount:1};}};
  const versiones=Array.from({length:5},(_,i)=>construirVersion({memo:new WeakMap(),entrada:{apiUnits:[],pending:[]},clave:`tope ${i} · SINTÉTICO`,plazos:null}));
  const e0=estadisticasVersiones(),errores=[],original=console.error;
  console.error=m=>errores.push(String(m));
  try{
    for(const v of versiones)persistirTrasConfirmar({},pool,config,v);
    assert.equal(estadisticasVersiones().persistencias_omitidas-e0.persistencias_omitidas,1);
    assert.equal(versiones[4].persistiendo,false,'la quinta no queda marcada: un corte nuevo la reintenta');
    assert.ok(errores.some(m=>m.includes('version-tablero:guardar')),'la omisión queda registrada');
    soltar();
    await esperarPersistencias();
  }finally{console.error=original;soltar();}
  assert.equal(estadisticasVersiones().persistidas-e0.persistidas,4);
  assert.ok(versiones.slice(0,4).every(v=>v.persistida));
});

// Como en Órdenes: la limpieza borraba la versión de una preparación que seguía en memoria y que los cortes siguientes
// reutilizaban creyéndola guardada (CONSULTA_VENCIDA en cada intento).
test('una versión que se reutiliza tras la limpieza sigue guardada: con uso reciente no se borra y sin él se guarda otra vez',async()=>{
  const app=await nuevaApp(),http=cliente(app),admin=await sesion('admin'),SQL='SELECT count(*)::int AS n FROM production_board_versions WHERE laboratory_id=$1 AND id=ANY($2::uuid[])';
  const cortar=async()=>{const id=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201).consulta_id;await esperarPersistencias();
    return {id,version:(await owner.query('SELECT version_id FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0].version_id};};
  const soltar=async version=>{
    await owner.query('DELETE FROM read_queries WHERE laboratory_id=$1 AND version_id=$2',[config.labId,version]);
    await owner.query("UPDATE production_board_versions SET created_at=clock_timestamp()-interval '10 minutes' WHERE laboratory_id=$1 AND id=$2",[config.labId,version]);};
  // Otro corte con su limpieza, sin cambiar la generación: la versión «actual» de esa limpieza es una que no existe.
  const limpiar=async()=>{const viejas=await versionesViejas(1);limpiarVersiones({},owner,config,randomUUID());assert.equal(await quedan(SQL,viejas),0,'la limpieza corrió');};
  try{
    const a=await cortar();await soltar(a.version);await limpiar();
    assert.equal((await owner.query(SQL,[config.labId,[a.version]])).rows[0].n,1,'con uso reciente no se borra');
    envejecerVersion(a.version,7*60_000);await limpiar();
    assert.equal(await quedan(SQL,[a.version]),0,'sin uso reciente se borra');
    const b=await cortar();assert.equal(b.version,a.version,'la preparación sigue en memoria');
    assert.equal((await owner.query(SQL,[config.labId,[b.version]])).rows[0].n,1,'se guardó otra vez');
    olvidarVersiones();assert.ok((await todas(http,admin,b.id)).items.length>0);
  }finally{await app.close();}
});
