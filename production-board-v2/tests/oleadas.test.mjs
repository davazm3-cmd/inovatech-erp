import {test} from 'node:test';
import assert from 'node:assert/strict';
import {p95,simultaneasMax,resumirOleadas} from '../dev/erp/volumen/oleadas.mjs';

test('p95 del arnés: con n<20 es el máximo; con n=100 es la sexta peor',()=>{
  assert.equal(p95([5,1,9,3]),9);
  const cien=Array.from({length:100},(_,i)=>i+1);
  assert.equal(p95(cien),95);
});

test('simultáneas: máximo de intervalos abiertos a la vez',()=>{
  assert.equal(simultaneasMax([]),0);
  assert.equal(simultaneasMax([{inicio_ms:0,fin_ms:10},{inicio_ms:5,fin_ms:15},{inicio_ms:10,fin_ms:20}]),2);
  assert.equal(simultaneasMax([{inicio_ms:0,fin_ms:10},{inicio_ms:1,fin_ms:9},{inicio_ms:2,fin_ms:8}]),3);
});

test('oleadas por cadencia y lecturas posteriores a la escritura',()=>{
  const m=(ruta,programado,inicio,ms,status=200)=>({ruta,programado_ms:programado,inicio_ms:inicio,fin_ms:inicio+ms,ms,status});
  const muestras=[
    m('/a',0,0,100),m('/a',0,5,300),m('/b',0,110,50,201),
    m('/a',60000,60000,200),m('/a',60000,60010,400),m('/b',60000,60210,80,500),
  ];
  const ventanas=[{inicio_ms:0,fin_ms:1000,elu:{utilization:0.9},p95_ms:30},{inicio_ms:60000,fin_ms:61000,elu:{utilization:0.5},p95_ms:10}];
  const r=resumirOleadas({muestras,intervaloMs:60000,duracionMs:120000,modo:'cadencia',
    escrituras:[{inicio_ms:59000,fin_ms:59600,commits_ms:[59200,59400,59600]}],ventanasLoop:ventanas,presupuestos:{'/a':2000}});
  assert.equal(r.oleadas.length,2);
  assert.deepEqual(r.oleadas[0].rutas['/a'],{n:2,p95_ms:300,max_ms:300,simultaneas_max:2,errores:0,presupuesto_ms:2000});
  assert.equal(r.oleadas[0].loop.elu_media,0.9);
  assert.equal(r.oleadas[1].rutas['/b'].errores,1);
  assert.equal(r.oleadas[1].rutas['/b'].presupuesto_ms,null);
  assert.equal(r.post_escritura.length,1);
  assert.equal(r.post_escritura[0].commit_ms,59600,'la referencia es el último COMMIT');
  assert.equal(r.post_escritura[0].distancia_a_oleada_ms,400);
  assert.equal(r.post_escritura[0].oleada_siguiente,2);
  assert.equal(r.post_escritura[0].n,3,'en cadencia, la oleada programada siguiente completa');
  assert.deepEqual(r.post_escritura[0].lapso_ms,[60000,60410]);
  assert.equal(r.post_escritura[0].loop.elu_media,0.5,'ELU sobre el lapso real de la oleada posterior');
  assert.deepEqual(r.post_escritura[0].commits_ms,[59200,59400,59600]);
  assert.equal(r.post_escritura[0].solapa_oleada,false);
  const dentro=resumirOleadas({muestras,intervaloMs:60000,duracionMs:120000,modo:'cadencia',escrituras:[{inicio_ms:60100,fin_ms:60700,commits_ms:[60300]}]});
  assert.equal(dentro.post_escritura[0].oleada_siguiente,2,'un commit dentro de la oleada 2 (60 000–60 410) se atribuye a la 2, no a la 3');
  assert.equal(dentro.post_escritura[0].distancia_a_oleada_ms,-300);
  assert.equal(dentro.post_escritura[0].solapa_oleada,true);
  assert.equal(r.todas['/a'].n,4);
});

test('oleadas libres agrupan por intervalo de inicio y rechazan parámetros inválidos',()=>{
  const muestras=[{ruta:'/a',inicio_ms:10,fin_ms:20,ms:10,status:200},{ruta:'/a',inicio_ms:60500,fin_ms:60600,ms:100,status:200}];
  const r=resumirOleadas({muestras,intervaloMs:60000,duracionMs:90000,escrituras:[{inicio_ms:0,fin_ms:900,commits_ms:[300]}]});
  assert.equal(r.oleadas.length,2);
  assert.equal(r.oleadas[0].n,1);assert.equal(r.oleadas[1].n,1);
  assert.equal(r.oleadas[1].loop.ventanas,0);
  assert.equal(r.post_escritura[0].n,1,'en modo libre cubre 1,25 intervalos desde el commit (incluye la oleada derivada)');
  assert.equal(r.post_escritura[0].distancia_a_oleada_ms,60200);
  // Una lectura de la oleada 1 iniciada tras el commit no diluye la ELU con las ventanas de reposo intermedias.
  const ventanas=[{inicio_ms:0,fin_ms:2000,elu:{utilization:0.9}},...Array.from({length:58},(_,i)=>({inicio_ms:2000+i*1000,fin_ms:3000+i*1000,elu:{utilization:0.05}})),{inicio_ms:60000,fin_ms:62000,elu:{utilization:0.9}}];
  const diluible=resumirOleadas({muestras:[{ruta:'/a',inicio_ms:1200,fin_ms:1900,ms:700,status:200},{ruta:'/a',inicio_ms:60500,fin_ms:61000,ms:500,status:200}],
    intervaloMs:60000,duracionMs:90000,escrituras:[{inicio_ms:0,fin_ms:1100,commits_ms:[1000]}],ventanasLoop:ventanas});
  assert.equal(diluible.post_escritura[0].n,2);
  assert.equal(diluible.post_escritura[0].loop.ventanas,2,'solo las ventanas que solapan lecturas');
  assert.equal(diluible.post_escritura[0].loop.elu_media,0.9);
  assert.throws(()=>resumirOleadas({muestras,intervaloMs:0,duracionMs:1}),/inválidos/);
  assert.throws(()=>resumirOleadas({muestras,intervaloMs:1,duracionMs:1,modo:'otro'}),/modo/);
});
