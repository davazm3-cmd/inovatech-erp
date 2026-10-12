import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crearPerfilMemoria,claseSentencia} from '../dev/erp/volumen/perfil-memoria.mjs';

test('mide fases y tamaño sin conservar SQL, parámetros ni payload',async()=>{
  let ms=0,bytes=100;
  const perfil=crearPerfilMemoria({ahora:()=>ms,leerMemoria:()=>({rss:bytes,heap:bytes/2,
    external:2,array_buffers:1})});
  const cliente={};
  const observar=async(sql,valores=[])=>{ms+=10;bytes+=10;
    await perfil.observar(cliente,sql,valores,Promise.resolve({rowCount:1}));};
  await observar('INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)',
    ['lab','actor-privado','clave','consultarProduccion','firma-secreta']);
  await observar('INSERT INTO read_queries(laboratory_id,id,actor_id,resource)',
    ['lab','consulta-privada','actor-privado','produccion']);
  await observar('ROLLBACK TO SAVEPOINT business');
  await observar('INSERT INTO read_query_items(laboratory_id,query_id,position,payload)',
    ['lab','consulta-privada','["secreto"]']);
  await observar('COMMIT');
  const informe=perfil.informe();
  assert.equal(informe.cortes.length,1);
  assert.equal(informe.cortes[0].payload_bytes,Buffer.byteLength('["secreto"]'));
  assert.ok(informe.cortes[0].antes_guardar);
  assert.ok(informe.cortes[0].confirmado);
  assert.equal(informe.pico_cortes_activos,1);
  assert.equal(informe.ventanas[0].rss_max,150);
  assert.doesNotMatch(JSON.stringify(informe),/secreto|actor-privado|consulta-privada|firma-secreta|INSERT|SELECT/);
});

test('acota los cortes por recurso y registra cancelación completa',async()=>{
  const perfil=crearPerfilMemoria({ahora:()=>0,leerMemoria:()=>({rss:1,heap:1,external:0,array_buffers:0})});
  for(let i=0;i<21;i++){
    const cliente={};
    await perfil.observar(cliente,'INSERT INTO operations(x)',[0,0,0,'consultarOrdenes'],Promise.resolve());
    await perfil.observar(cliente,'ROLLBACK',[],Promise.resolve());
  }
  const informe=perfil.informe();
  assert.equal(informe.contadores.ordenes,20);
  assert.equal(informe.cortes_omitidos,1);
  assert.equal(informe.cortes.filter(c=>c.error).length,20);
});

test('clasifica fuentes y guardias por firmas fijas sin publicar SQL',()=>{
  assert.equal(claseSentencia('WITH tablas AS (SELECT 1) SELECT 1'),'guardia_cache_version');
  assert.equal(claseSentencia('SELECT (extract(epoch FROM clock_timestamp())*1000)::text AS ahora_ms'),'guardia_cache_reloj');
  assert.equal(claseSentencia('SELECT pg_snapshot_xip($1::pg_snapshot)'),'guardia_cache_mvcc');
  assert.equal(claseSentencia('WITH elegibles AS MATERIALIZED (SELECT 1) SELECT 1'),'fuente_unidades');
  assert.equal(claseSentencia('WITH corte_ordenes AS MATERIALIZED (SELECT 1) SELECT 1'),'fuente_ordenes');
  assert.equal(claseSentencia('SELECT pu.id,pu.code,pu.order_id,oa.folio FROM production_units pu'),'consumo_unidades');
  assert.equal(claseSentencia('WITH\n ch AS MATERIALIZED (SELECT * FROM inventory_material_charges($1)) SELECT 1'),'consumo_cargos');
});

test('atribuye consultas simultáneas al cliente y fase correctos, y conserva rollback',async()=>{
  let ms=0;
  const perfil=crearPerfilMemoria({ahora:()=>ms,leerMemoria:()=>({rss:1,heap:1,external:0,array_buffers:0})});
  const a={},b={};
  const diferida=()=>{let resolver;const promesa=new Promise(resolve=>{resolver=resolve;});return {promesa,resolver};};
  const opA=diferida(),opB=diferida();
  ms=1;perfil.observar(a,'INSERT INTO operations(x)',[0,0,0,'consultarProduccion'],opA.promesa,ms);
  ms=2;perfil.observar(b,'INSERT INTO operations(x)',[0,0,0,'consultarConsumoUP'],opB.promesa,ms);
  ms=5;opA.resolver();await opA.promesa;
  ms=6;opB.resolver();await opB.promesa;
  const fuente=diferida(),cargos=diferida();
  ms=10;perfil.observar(a,'WITH elegibles AS MATERIALIZED (SELECT secreto) SELECT 1',[],fuente.promesa,ms);
  ms=11;perfil.observar(b,'WITH ch AS MATERIALIZED (SELECT * FROM inventory_material_charges($1)) SELECT 1',[],cargos.promesa,ms);
  ms=21;cargos.resolver();await cargos.promesa;
  ms=31;fuente.resolver();await fuente.promesa;
  ms=32;await perfil.observar(a,'INSERT INTO read_queries(x)',[0,0,0,'produccion'],Promise.resolve(),ms);
  ms=33;await perfil.observar(a,'INSERT INTO read_query_items(x)',[0,0,'["paciente secreto"]'],Promise.resolve(),ms);
  ms=34;await perfil.observar(a,'COMMIT',[],Promise.resolve(),ms);
  ms=35;await perfil.observar(b,'ROLLBACK TO SAVEPOINT business',[],Promise.resolve(),ms);
  ms=36;await perfil.observar(b,'ROLLBACK',[],Promise.resolve(),ms);
  ms=37;await perfil.observar(a,'SELECT secreto posterior',[],Promise.resolve(),ms);
  const informe=perfil.informe(),produccion=informe.cortes.find(c=>c.recurso==='produccion');
  const consumo=informe.cortes.find(c=>c.recurso==='consumo-up');
  assert.equal(produccion.consultas_por_clase.find(c=>c.clase==='fuente_unidades').total_ms,21);
  assert.equal(consumo.consultas_por_clase.find(c=>c.clase==='consumo_cargos').total_ms,10);
  assert.equal(produccion.tramos.calculo_ms,27);
  assert.equal(produccion.tramos.calculo_sql_ms,21);
  assert.equal(produccion.tramos.calculo_fuera_sql_ms,6);
  assert.ok(produccion.confirmado);assert.ok(consumo.error);
  assert.equal(consumo.consultas_por_clase.find(c=>c.clase==='rollback').n,2);
  assert.ok(produccion.consultas_por_hash.every(c=>/^[0-9a-f]{64}$/.test(c.sha256)));
  assert.doesNotMatch(JSON.stringify(informe),/paciente secreto|SELECT secreto|inventory_material_charges|INSERT INTO/);
});

test('limita huellas por corte sin perder suma por clase',async()=>{
  let ms=0;
  const perfil=crearPerfilMemoria({ahora:()=>ms,leerMemoria:()=>({rss:1,heap:1,external:0,array_buffers:0})});
  const cliente={};
  await perfil.observar(cliente,'INSERT INTO operations(x)',[0,0,0,'consultarOrdenes'],Promise.resolve(),ms);
  for(let i=0;i<45;i++){
    ms++;
    await perfil.observar(cliente,`SELECT ${i} /* secreto */`,[],Promise.resolve(),ms);
  }
  ms++;await perfil.observar(cliente,'ROLLBACK',[],Promise.resolve(),ms);
  const corte=perfil.informe().cortes[0];
  assert.equal(corte.consultas_por_hash.length,40);
  assert.equal(corte.consultas_por_clase.find(c=>c.clase==='otra').n,45);
  assert.equal(corte.huellas_omitidas,7);
  assert.doesNotMatch(JSON.stringify(corte),/secreto|SELECT/);
});

test('acota huellas con promesas simultáneas y cuenta fallos sin perder el corte',async()=>{
  let ms=0;
  const perfil=crearPerfilMemoria({ahora:()=>ms,leerMemoria:()=>({rss:1,heap:1,external:0,array_buffers:0})});
  const cliente={};
  await perfil.observar(cliente,'INSERT INTO operations(x)',[0,0,0,'consultarOrdenes'],Promise.resolve(),ms);
  const pendientes=[];
  for(let i=0;i<50;i++){
    let resolver,rechazar;
    const promesa=new Promise((ok,error)=>{resolver=ok;rechazar=error;});
    promesa.catch(()=>{});
    perfil.observar(cliente,`SELECT ${i} /* privado */`,[],promesa,ms);
    pendientes.push({promesa,resolver,rechazar});
  }
  ms=10;
  pendientes[49].rechazar(new Error('fallo privado'));
  for(const p of pendientes.slice(0,49))p.resolver();
  await Promise.allSettled(pendientes.map(p=>p.promesa));
  ms=11;await perfil.observar(cliente,'ROLLBACK',[],Promise.resolve(),ms);
  const corte=perfil.informe().cortes[0];
  assert.equal(corte.consultas_por_hash.length,40);
  assert.equal(corte.consultas_total,52);
  assert.equal(corte.consultas_errores,1);
  assert.equal(corte.consultas_por_clase.find(c=>c.clase==='otra').n,50);
  assert.equal(corte.consultas_por_clase.find(c=>c.clase==='otra').errores,1);
  assert.equal(corte.huellas_omitidas,12);
  assert.ok(corte.error);
  assert.doesNotMatch(JSON.stringify(corte),/privado|SELECT|fallo/);
});
