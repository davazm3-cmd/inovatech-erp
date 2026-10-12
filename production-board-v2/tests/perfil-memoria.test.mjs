import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crearPerfilMemoria} from '../dev/erp/volumen/perfil-memoria.mjs';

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
